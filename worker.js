importScripts('wasm_exec.js')
const go=new Go()
const ready=fetch('jobs.wasm').then(r=>r.arrayBuffer()).then(b=>WebAssembly.instantiate(b,go.importObject)).then(x=>{go.run(x.instance)})
onmessage=async e=>{try{await ready;const result=compute(e.data);setTimeout(()=>postMessage(result),e.data.Kind.includes('demo')?2000:100)}catch(error){postMessage({error:String(error)})}}
