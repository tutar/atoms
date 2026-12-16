import { createServer } from "node:http";
createServer(async (req, res) => {
  if (req.url === "/health") return res.end("ok");
  if (req.url === "/suggest" && req.method === "POST") {
    const response = await fetch(process.env.ATOMS_MODEL_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + process.env.ATOMS_MODEL_TOKEN,
      },
      body: JSON.stringify({ prompt: "推荐一份午餐" }),
    }).catch(() => null);
    res.setHeader("content-type", "text/plain;charset=utf-8");
    if (response?.status === 429)
      return res.writeHead(429).end("模型额度已耗尽");
    if (!response?.ok) return res.writeHead(502).end("模型请求失败");
    return res.end((await response.json()).text);
  }
  res.setHeader("content-type", "text/html;charset=utf-8");
  res.end(`<button>午餐建议</button><p></p><script>
 document.querySelector('button').onclick=async()=>{
 document.querySelector('p').textContent=await (await fetch('./suggest',{method:'POST'})).text()
 }
 </script>`);
}).listen(8083);
