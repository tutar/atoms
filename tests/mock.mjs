import { createServer } from "node:http";
const filePath = "/workspace/app/index.html";
const steps = [
  [
    "question",
    {
      questions: [
        {
          header: "Color",
          question: "Which color?",
          options: [
            { label: "Blue", description: "Cool" },
            { label: "Red", description: "Warm" },
          ],
        },
      ],
    },
  ],
  ["write", { filePath, content: "Hello Blue" }],
  [
    "write",
    {
      filePath: "/workspace/app/atoms.json",
      content: JSON.stringify({
        name: "Hello",
        start: "python3 -m http.server 8080",
        port: 8080,
        healthPath: "/",
      }),
    },
  ],
  ["edit", { filePath, oldString: "Blue", newString: "Green" }],
  [
    "bash",
    {
      command: "cat index.html && echo Bearer mock-secret",
      description: "Confirm text",
    },
  ],
];

const mock = createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  const b = JSON.parse(body);
  if (
    req.url != "/v1/chat/completions" ||
    req.headers.authorization !== "Bearer mock-platform-key" ||
    b.model !== "mock-model"
  )
    return res.writeHead(400).end();
  if (b.messages[0]?.content === "推荐一份午餐")
    return res.end(
      JSON.stringify({
        choices: [{ message: { content: "今天吃面" } }],
        usage: { prompt_tokens: 12, completion_tokens: 4 },
      }),
    );
  const messages = JSON.stringify(b.messages);
  const exhaust = messages.includes("TEST_BUDGET");
  const aux = !b.tools?.length;
  let n = b.messages.filter((x) => x.role === "tool").length;
  let actions = steps;
  const inspect = messages.includes("TEST_INSPECT");
  if (inspect) {
    actions = [];
  } else if (messages.includes("TEST_DELAY")) {
    actions = [
      [
        "write",
        {
          filePath: "/workspace/app/atoms.json",
          content: JSON.stringify({
            name: "Delay",
            build: "sleep 60",
            start: "python3 -m http.server 8080",
            port: 8080,
            healthPath: "/",
          }),
        },
      ],
    ];
  } else if (messages.includes("TEST_RENDER")) {
    const blank = "<div></div>";
    const broken = "Oops<script>throw Error()</script>";
    actions = [["write", { filePath, content: blank }], steps[2]];
    if (messages.includes("页面白屏"))
      actions.push(["edit", { filePath, oldString: blank, newString: broken }]);
    if (messages.includes("首次渲染异常"))
      actions.push([
        "edit",
        { filePath, oldString: broken, newString: "Fixed" },
      ]);
  } else {
    if (n === 3 && !messages.includes("green")) n = 20;
    if (n === 5) n = messages.includes("pause") ? 0 : 20;
  }
  const [name, input] = aux ? [] : (actions[n++] ?? []);
  const data = name
    ? {
        tool_calls: [
          {
            index: 0,
            id: "call_" + n,
            type: "function",
            function: { name, arguments: JSON.stringify(input) },
          },
        ],
      }
    : {
        content: aux
          ? "Auxiliary"
          : inspect &&
              messages.includes("image_url") &&
              messages.includes("data:image/jpeg;base64,") &&
              messages.includes("border-radius") &&
              messages.includes("投给面馆")
            ? "收到图片和元素"
            : "Done",
      };
  const stream = (delta, finish_reason = null) => ({
    id: "chatcmpl-abc",
    created: Math.floor(Date.now() / 1000),
    model: b.model,
    object: "chat.completion.chunk",
    choices: [{ index: 0, delta, finish_reason }],
    ...(finish_reason
      ? {
          usage: {
            prompt_tokens: exhaust ? 1000 : 10,
            completion_tokens: 5,
            total_tokens: exhaust ? 1005 : 15,
          },
        }
      : {}),
  });
  if (!b.stream)
    return res.writeHead(200, { "Content-Type": "application/json" }).end(
      JSON.stringify({
        object: "chat.completion",
        choices: [
          {
            index: 0,
            message: { role: "assistant", ...data },
            finish_reason: "stop",
          },
        ],
      }),
    );
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  for (const c of [
    stream({ role: "assistant", ...data }),
    stream({}, name ? "tool_calls" : "stop"),
  ])
    res.write("data: " + JSON.stringify(c) + "\n\n");
  res.end("data: [DONE]\n\n");
}).listen(45031);
