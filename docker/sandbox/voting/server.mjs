import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
const db = new DatabaseSync("/workspace/data/votes.sqlite");
db.exec("CREATE TABLE IF NOT EXISTS votes(restaurant TEXT)");
createServer(async (req, res) => {
  if (req.url === "/health") return res.end("ok");
  if (req.url === "/votes") {
    if (req.method === "POST") {
      let body = "";
      for await (const chunk of req) body += chunk;
      try {
        const { restaurant } = JSON.parse(body);
        if (!["面馆", "食堂"].includes(restaurant)) throw Error();
        db.prepare("INSERT INTO votes VALUES (?)").run(restaurant);
      } catch {
        return res.writeHead(400).end();
      }
    }
    return res
      .writeHead(200, { "content-type": "application/json" })
      .end(
        JSON.stringify(
          db
            .prepare(
              "SELECT restaurant,count(*) AS votes FROM votes GROUP BY restaurant ORDER BY votes DESC",
            )
            .all(),
        ),
      );
  }
  if (req.url === "/vote.js")
    return res.writeHead(200, { "content-type": "text/javascript" }).end(`
 async function update(restaurant) {
 const result=await fetch("./votes",restaurant?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({restaurant})}:{})
 document.querySelector("output").textContent=(await result.json()).map(x=>x.restaurant+" "+x.votes+" 票").join(" · ")
 }
 for(const button of document.querySelectorAll("button")) button.onclick=()=>update(button.value)
 update()
 `);
  res
    .writeHead(200, { "content-type": "text/html;charset=utf-8" })
    .end(
      '<h1>午餐投票</h1><button value="面馆">投给面馆</button><button value="食堂">投给食堂</button><output></output><script src="./vote.js"></script>',
    );
}).listen(8083, "0.0.0.0");
