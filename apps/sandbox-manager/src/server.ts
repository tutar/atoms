import Docker from "dockerode";
import Fastify from "fastify";

const docker = new Docker();
const project = process.env.PROJECT!;
const manager = Fastify();
async function ensure(id: string) {
  const host = project + "-demo-" + id;
  const network = docker.getNetwork(host);
  const info = await network.inspect().catch(async (error) => {
    if (error.statusCode !== 404) throw error;
    return (
      await docker.createNetwork({ Name: host, Internal: true })
    ).inspect();
  });
  const [api] = await docker.listContainers({
    filters: {
      label: [
        "com.docker.compose.project=" + project,
        "com.docker.compose.service=api",
      ],
    },
  });
  if (!info.Containers?.[api.Id]) await network.connect({ Container: api.Id });
  const container = docker.getContainer(host);
  const state = await container.inspect().catch(async (error) => {
    if (error.statusCode !== 404) throw error;
    const created = await docker.createContainer({
      name: host,
      Image: project + "-sandbox",
      HostConfig: {
        NetworkMode: host,
        Init: true,
        Memory: 1073741824,
        NanoCpus: 1e9,
        PidsLimit: 256,
        CapDrop: ["ALL"],
        SecurityOpt: ["no-new-privileges"],
        Binds: [host + "-workspace:/workspace", host + "-session:/home/node"],
      },
    });
    return created.inspect();
  });
  if (!state.State.Running) await container.start();
  return { host, containerId: state.Id };
}
async function command(
  container: Docker.Container,
  Cmd: string[],
  User = "node",
  detached = false,
) {
  const task = await container.exec({
    Cmd,
    User,
    Tty: true,
    AttachStdout: !detached,
    AttachStderr: !detached,
    Env: ["HOME=/home/" + User],
  });
  const stream = await task.start({ Detach: detached, Tty: true });
  if (detached) return "";
  let result = "";
  for await (const chunk of stream) if (result.length < 16384) result += chunk;
  if ((await task.inspect()).ExitCode !== 0) throw Error("command failed");
  return result;
}
async function start(id: string, fixture?: string) {
  const target = await ensure(id);
  const container = docker.getContainer(target.containerId);
  if (fixture) {
    if (!["static", "counter", "broken", "voting"].includes(fixture)) throw Error();
    await command(container, ["cp", "-r", "/fixtures/" + fixture + "/.", "."]);
  }
  const { name, start, install, build, port, healthPath } = JSON.parse(
    await command(container, ["cat", "atoms.json"]),
  );
  if (
    !Number.isInteger(port) ||
    port < 1024 ||
    port > 65535 ||
    port === 4096 ||
    typeof healthPath !== "string" ||
    !healthPath.startsWith("/") ||
    [name, start, ...[install, build].filter((x) => x !== undefined)].some(
      (x) => typeof x !== "string" || !x.trim(),
    )
  )
    throw Error("invalid atoms.json");
  // In this PID namespace the unprivileged demo user can signal only its own processes.
  await command(container, ["sh", "-c", "kill -9 -1 || true"], "demo");
  for (const step of [install, build])
    if (step) await command(container, ["sh", "-c", step]);
  await command(container, ["sh", "-c", start], "demo", true);
  return { ...target, port, healthPath };
}
const pending = new Map<string, Promise<unknown>>();
manager.post<{
  Params: { id: string; action: string };
  Body: { fixture?: string };
}>("/:id/:action", async (req, reply) => {
  const { id, action } = req.params;
  if (!/^[a-f0-9-]{36}$/.test(id) || !["ensure", "start"].includes(action))
    return reply.code(400).send();
  const current = (pending.get(id) ?? Promise.resolve())
    .catch(() => {})
    .then(() =>
      action === "ensure" ? ensure(id) : start(id, req.body?.fixture),
    );
  pending.set(id, current);
  try {
    return await current;
  } catch (error) {
    console.error(error);
    return reply.code(502).send({ message: "运行环境启动失败" });
  } finally {
    if (pending.get(id) === current) pending.delete(id);
  }
});
await manager.listen({ host: "0.0.0.0", port: 3001 });
