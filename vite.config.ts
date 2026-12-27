import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
// Serve only the two local language files under the same URL in dev and production.
function ocrLanguages():Plugin {
  const files=new Map(['tha','eng'].map(lang=>['ocr/'+lang+'.traineddata.gz',
    'node_modules/@tesseract.js-data/'+lang+'/4.0.0/'+lang+'.traineddata.gz']))
  return {
    name:'local-ocr-languages',
    configureServer(server){
      server.middlewares.use((req,res,next)=>{
        const path=files.get(req.url?.slice(1)??'')
        if(!path)return next()
        res.setHeader('Content-Type','application/octet-stream')
        res.end(readFileSync(path))
      })
    },
    generateBundle(){
      for(const [fileName,path] of files)this.emitFile({type:'asset',fileName,source:readFileSync(path)})
    },
  }
}
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), ocrLanguages()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          includeDependenciesRecursively: false,
          groups: [
            { name: 'validation', test: /node_modules[\\/]zod[\\/]/ },
            { name: 'react-dom', test: /node_modules[\\/](?:react|react-dom|scheduler)[\\/]/ },
          ],
        },
      },
    },
  },
  server: { host: '127.0.0.1', port: 3000, strictPort: true },
})
