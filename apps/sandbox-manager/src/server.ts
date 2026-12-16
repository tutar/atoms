import { readFileSync } from "node:fs";
import Docker from "dockerode";
import Fastify from "fastify";

const docker = new Docker();
const project = process.env.PROJECT!;
const manager = Fastify();
const prefix = project + "-demo-";
const capacity = Number(process.env.MAX_RUNNING || 3);
class CapacityError extends Error {}
// Serialize admission across Demos until Docker reports the newly started container.
let admission = Promise.resolve();
function ensure(id: string) {
  const target = admission.then(() => provision(id));
  admission = target.then(
    () => {},
    () => {},
  );
  return target;
}
async function provision(id: string) {
  const running = await docker.listContainers({
    filters: { name: ["^/" + prefix] },
  });
  if (
    !running.some((c) => c.Names.includes("/" + prefix + id)) &&
    running.length >= capacity
  )
    throw new CapacityError();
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
  if (!info.Containers?.[api.Id])
    await network.connect({
      Container: api.Id,
      EndpointConfig: { Aliases: ["atoms-gateway"] },
    });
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
  env: string[] = [],
  limit = 16384,
) {
  const task = await container.exec({
    Cmd,
    User,
    Tty: true,
    AttachStdout: !detached,
    AttachStderr: !detached,
    Env: ["HOME=/home/" + User, ...env],
  });
  const stream = await task.start({ Detach: detached, Tty: true });
  if (detached) return "";
  let result = "";
  stream.setEncoding("utf8");
  for await (const chunk of stream) if (result.length < limit) result += chunk;
  if ((await task.inspect()).ExitCode !== 0) throw Error("command failed");
  return result;
}
async function start(
  id: string,
  runtimeToken: string,
  signal: AbortSignal,
  fixture?: string,
) {
  const target = await ensure(id);
  signal.throwIfAborted();
  const container = docker.getContainer(target.containerId);
  if (fixture) {
    if (!["static", "counter", "broken", "voting", "model"].includes(fixture))
      throw Error();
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
    if (step) {
      signal.throwIfAborted();
      await command(container, ["sh", "-c", step]);
    }
  signal.throwIfAborted();
  await command(container, ["sh", "-c", start], "demo", true, [
    "ATOMS_MODEL_URL=http://atoms-gateway:3002/runtime",
    "ATOMS_MODEL_TOKEN=" + runtimeToken,
  ]);
  return { ...target, port, healthPath };
}
async function cleanup(id: string, action: string) {
  const host = prefix + id;
  const container = docker.getContainer(host);
  function absent(error: { statusCode: number }) {
    if (error.statusCode !== 404) throw error;
  }
  if (action === "stop") {
    await container.stop({ t: 2 }).catch((e) => {
      if (e.statusCode !== 304) absent(e);
    });
  } else {
    await container.remove({ force: true }).catch(absent);
    if (action === "delete") {
      for (const suffix of ["-workspace", "-session"])
        await docker
          .getVolume(host + suffix)
          .remove()
          .catch(absent);
      const network = docker.getNetwork(host);
      const info = await network.inspect().catch(absent);
      if (info) {
        for (const Container of Object.keys(info.Containers ?? {}))
          await network.disconnect({ Container, Force: true });
        await network.remove();
      }
    }
  }
  return { ok: true };
}
async function agent(id: string, token: string, password: string) {
  const target = await ensure(id);
  const config = {
    model: "atoms/default",
    small_model: "atoms/default",
    enabled_providers: ["atoms"],
    provider: {
      atoms: {
        npm: "@ai-sdk/openai-compatible",
        name: "Atoms",
        options: { baseURL: "http://atoms-gateway:3002/v1", apiKey: token },
        models: {
          default: {
            name: "Default",
            tool_call: true,
            attachment: true,
            modalities: { input: ["text", "image"], output: ["text"] },
            limit: { context: 128000, output: 8192 },
          },
        },
      },
    },
    permission: {
      "*": "deny",
      read: "allow",
      glob: "allow",
      grep: "allow",
      list: "allow",
      bash: "allow",
      edit: "allow",
      question: "allow",
      todowrite: "allow",
    },
    autoupdate: false,
    share: "disabled",
  };
  await command(
    docker.getContainer(target.containerId),
    [
      "flock",
      "-n",
      "/home/node/agent.lock",
      "opencode",
      "serve",
      "--hostname",
      "0.0.0.0",
      "--port",
      "4096",
    ],
    "node",
    true,
    [
      "OPENCODE_CONFIG_CONTENT=" + JSON.stringify(config),
      "OPENCODE_SERVER_PASSWORD=" + password,
      "OPENCODE_ENABLE_QUESTION_TOOL=1",
      "OPENCODE_DISABLE_DEFAULT_PLUGINS=1",
      "OPENCODE_DISABLE_MODELS_FETCH=1",
      "OPENCODE_DISABLE_AUTOUPDATE=1",
    ],
  );
  return target;
}
const reader = readFileSync(new URL("./files.py", import.meta.url), "utf8");
manager.post<{ Params: { id: string }; Body: { path?: string } }>(
  "/:id/files",
  async (req, reply) => {
    const { id } = req.params;
    if (!/^[a-f0-9-]{36}$/.test(id)) return reply.code(400).send();
    const container = docker.getContainer(project + "-demo-" + id);
    const output = await command(
      container,
      [
        "timeout",
        "5",
        "/usr/bin/python3",
        "-I",
        "-c",
        reader,
        req.body.path ?? "",
      ],
      "node",
      false,
      [],
      2 ** 21,
    );
    return { data: JSON.parse(output) };
  },
);
const launches = new Map<string, AbortController>();
const pending = new Map<string, Promise<unknown>>();
manager.post<{
  Params: { id: string; action: string };
  Body: {
    deadline: number;
    runtimeToken: string;
    fixture?: string;
    token: string;
    password: string;
  };
}>("/:id/:action", async (req, reply) => {
  const { id, action } = req.params;
  if (
    !/^[a-f0-9-]{36}$/.test(id) ||
    ![
      "ensure",
      "start",
      "agent",
      "stop",
      "rebuild",
      "delete",
      "inspect",
    ].includes(action)
  )
    return reply.code(400).send();
  if (action === "stop") launches.get(id)?.abort();
  const current = (pending.get(id) ?? Promise.resolve())
    .catch(() => {})
    .then(async () => {
      switch (action) {
        case "inspect": {
          const state = await docker
            .getContainer(prefix + id)
            .inspect()
            .catch((error) => {
              if (error.statusCode !== 404) throw error;
            });
          if (state?.State.Running) await ensure(id);
          return {
            running: state?.State.Running ?? false,
            containerId: state?.Id,
          };
        }
        case "agent":
          return agent(id, req.body.token, req.body.password);
        case "ensure":
          return ensure(id);
        case "start": {
          const controller = new AbortController();
          launches.set(id, controller);
          const abort = () => controller.abort();
          const timer = setTimeout(
            abort,
            Math.max(0, Math.min(600000, req.body.deadline - Date.now())),
          );
          reply.raw.once("close", abort);
          // Stop the entire process tree, including children of install/build.
          // Keep cleanup in the same queue so it cannot stop a later launch.
          let stopping: Promise<unknown> | undefined;
          controller.signal.addEventListener(
            "abort",
            () => {
              stopping = cleanup(id, "stop").catch(() => {});
            },
            { once: true },
          );
          try {
            if (reply.raw.destroyed || Date.now() >= req.body.deadline) abort();
            controller.signal.throwIfAborted();
            const target = await start(
              id,
              req.body.runtimeToken,
              controller.signal,
              req.body.fixture,
            );
            controller.signal.throwIfAborted();
            return target;
          } finally {
            clearTimeout(timer);
            launches.delete(id);
            reply.raw.off("close", abort);
            await stopping;
          }
        }
        default:
          return cleanup(id, action);
      }
    });
  pending.set(id, current);
  try {
    return await current;
  } catch (error) {
    if (error instanceof CapacityError) return reply.code(503).send();
    console.error(error);
    return reply.code(502).send({ message: "运行环境启动失败" });
  } finally {
    if (pending.get(id) === current) pending.delete(id);
  }
});
await manager.listen({ host: "0.0.0.0", port: 3001 });
