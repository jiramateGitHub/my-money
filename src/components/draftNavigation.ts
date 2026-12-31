// Register before HashRouter: an earlier history listener can unmount the editor
// during popstate. Undo cancelled traversals without pushing duplicate entries.
export function guardDraftNavigation(event:PopStateEvent){
  const dialog=document.querySelector<HTMLDialogElement>('dialog[open][data-discard]')
  if(!dialog)return
  const index=Number(dialog.dataset.historyIndex)
  const destination=event.state?.idx
  if(!Number.isInteger(index)||!Number.isInteger(destination)||destination===index)return
  if(window.confirm(dialog.dataset.discard))return
  event.stopImmediatePropagation()
  window.history.go(index-destination)
}
