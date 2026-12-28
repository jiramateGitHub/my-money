import { initializeApp } from 'firebase/app'
import { connectFirestoreEmulator, getFirestore, setLogLevel } from 'firebase/firestore'
import { canAccessWorkspace } from '../../src/lib/allowedAccounts'

declare const __LOCAL_EMULATOR_PORT__:number
const projectId='demo-my-money'
export const uid=new URLSearchParams(location.search).get('owner')??''
const allowed=new Set(['qa-source','qa-target'])
if(location.hostname!=='127.0.0.1'||!allowed.has(uid)||!Number.isInteger(__LOCAL_EMULATOR_PORT__))throw Error('Emulator only')
// The contention test deliberately causes rejected commits. Keep request bodies out of Vite logs.
setLogLevel('silent')

function client(name:string,identity?:string){
 const app=initializeApp({projectId,apiKey:'demo-only',appId:'demo-only'},name)
 const db=getFirestore(app)
 connectFirestoreEmulator(db,'127.0.0.1',__LOCAL_EMULATOR_PORT__,identity?{mockUserToken:{sub:identity}}:{})
 return {app,db}
}
const {app,db}=client('owner',uid)
export {db}
export const firebase={app,auth:{currentUser:{uid}}}
export const canAccessUid=(requested:string,authenticated?:string)=>canAccessWorkspace(requested,authenticated,allowed)
export const anonymous=()=>client('anonymous').db
export const outsider=()=>client('outsider','qa-unknown').db
