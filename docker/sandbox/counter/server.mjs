import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
const db = new DatabaseSync("/workspace/data/count.sqlite");
db.exec("CREATE TABLE IF NOT EXISTS clicks(id INTEGER PRIMARY KEY)");
createServer((req, res) => {
  if (req.url === "/health") return res.end("ok");
  if (req.url === "/count") {
    if (req.method === "POST") db.exec("INSERT INTO clicks DEFAULT VALUES");
    return res.end(
      String(db.prepare("SELECT count(*) AS n FROM clicks").get().n),
    );
  }
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.end(`<output></output><button onclick="count('POST')">加一</button>
<script>async function count(method){
 const value=await (await fetch('./count',{method})).text()
 document.querySelector("output").textContent='计数 '+value
}count('GET')</script>`);
}).listen(8082, "0.0.0.0");
