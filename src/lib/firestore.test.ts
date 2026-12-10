import { beforeEach,describe,it,expect,vi } from 'vitest'
import { ownerDb } from './firestore'
import { canAccessWorkspace } from './allowedAccounts'
const state=vi.hoisted(()=>({currentUser:null as {uid:string}|null,enabled:true,db:{},app:{}}))
vi.mock('./firebase',()=>({
 get firebase(){return state.enabled?{app:state.app,auth:{currentUser:state.currentUser}}:null},
 canAccessUid:(requested:string,authenticated:string|undefined)=>canAccessWorkspace(requested,authenticated,new Set(['test-account','real-account']))
}))
vi.mock('firebase/firestore',()=>({getFirestore:vi.fn(()=>state.db)}))
beforeEach(()=>{state.currentUser=null;state.enabled=true})
describe('Firestore client guard (mock SDK)',()=>{
 it('allows either authorized user to access their own workspace',()=>{
  for(const uid of ['test-account','real-account']){state.currentUser={uid};expect(ownerDb(uid)).toBe(state.db)}
 })
 it('denies cross-workspace access even when both UIDs are authorized',()=>{
  state.currentUser={uid:'test-account'}
  expect(()=>ownerDb('real-account')).toThrow()
  state.currentUser={uid:'real-account'}
  expect(()=>ownerDb('test-account')).toThrow()
 })
 it('rejects unauthenticated, unlisted and unconfigured sessions',()=>{
  expect(()=>ownerDb('test-account')).toThrow()
  state.currentUser={uid:'stranger'};expect(()=>ownerDb('stranger')).toThrow()
  state.currentUser={uid:'test-account'};state.enabled=false;expect(()=>ownerDb('test-account')).toThrow()
 })
})
