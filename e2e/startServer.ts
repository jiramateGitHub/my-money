import type { FullConfig } from '@playwright/test'
import { createServer } from 'vite'

export default async function startServer(config:FullConfig){
  const {hostname,port}=new URL(config.projects[0].use.baseURL!)
  // Keep synthetic tests independent from local Firebase configuration and the dev server.
  const server=await createServer({
    envDir:false,
    envPrefix:'E2E_PUBLIC_',
    cacheDir:'node_modules/.vite-e2e',
    server:{host:hostname,port:Number(port),strictPort:true,hmr:false},
  })
  try{
    await server.listen()
  }catch(error){
    await server.close()
    throw error
  }
  return ()=>server.close()
}
