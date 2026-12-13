const http=require('node:http'),fs=require('node:fs')
http.createServer((req,res)=>{
 const path=req.url==='/'?'index.html':req.url.slice(1)
 if(!/^(index\.html|app\.js|style\.css|vendor\/[\w.-]+)$/.test(path)||!fs.existsSync(path)){res.writeHead(404);res.end();return}
 res.setHeader('Content-Type',({'js':'text/javascript','css':'text/css','html':'text/html'})[path.split('.').pop()]||'text/plain')
 fs.createReadStream(path).pipe(res)
}).listen(4173,'127.0.0.1',()=>console.log('http://127.0.0.1:4173'))
