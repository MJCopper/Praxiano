// Merge sustain across controllers. A short grace period can bridge an
// accidental lift, but never carry the previous harmony into a new attack.
export function livePedal(send:(value:number)=>void, indicate:(down:boolean)=>void) {
  const held = new Map<string,number>()
  let timer:ReturnType<typeof setTimeout> | undefined
  let release = 0
  function cancel() {
    if (timer !== undefined) clearTimeout(timer)
    timer=undefined
  }
  function flush() {
    if (timer === undefined) return
    cancel()
    send(release)
  }
  function change(device:string,value:number,assist:boolean) {
    const wasDown=held.size>0
    if (value>=64) held.set(device,value)
    else held.delete(device)
    if (wasDown !== Boolean(held.size)) indicate(held.size>0)
    if (held.size) {
      cancel()
      send(Math.max(...held.values()))
    } else if (assist && (wasDown || timer!==undefined)) {
      release=value
      if (timer===undefined) timer=setTimeout(flush,80)
    } else {
      cancel()
      send(value)
    }
  }
  function remove(device:string) {
    if (held.has(device)) change(device,0,false)
    else flush()
  }
  function reset() {
    cancel()
    held.clear()
    indicate(false)
  }
  return {change,flush,remove,reset,devices:()=>held.keys()}
}
