const v = require('vscode')
const run = v.commands.executeCommand
const editor = 'chatgpt.conversationEditor'
function resource(tab) {
  const input = tab?.input
  if (input?.viewType === editor && input.uri?.scheme === 'openai-codex') return input.uri.toString()
}
function accepts(tab) {
  return resource(tab) || (tab?.input instanceof v.TabInputWebview && /codex|chatgpt/i.test(tab.input.viewType))
}
function section(row) { return row.pin ? '★ 고정' : row.group || '미분류' }
function activate(ctx) {
  const tabs = v.window.tabGroups
  const active = () => tabs.activeTabGroup.activeTab
  const rows = ctx.workspaceState.get('items', [])
  const live = new Map()
  const event = new v.EventEmitter()
  const findTab = row => tabs.all.flatMap(g=>g.tabs).find(t=>row.uri ? resource(t)===row.uri : live.get(row.id)===t)
  const provider = {
    onDidChangeTreeData:event.event,
    getChildren(parent) {
      if (parent) return parent.id ? [] : rows.filter(r=>section(r)===parent.name)
      return [...new Set(rows.map(section))].sort((a,b)=>Number(b==='★ 고정')-Number(a==='★ 고정')||a.localeCompare(b,'ko')).map(name=>({name}))
    },
    getTreeItem(r) {
      const item = new v.TreeItem(r.name, r.id ? 0 : 2)
      item.id=r.id || 'group:'+r.name
      item.iconPath=new v.ThemeIcon(r.id ? 'comment' : 'folder')
      if (r.id) {
        item.contextValue='thread'
        item.command={command:'shelfKR.open',title:'열기',arguments:[r]}
        if (!r.uri && !findTab(r)) item.description='다시 연결 필요'
      } else item.description=String(provider.getChildren(r).length)
      return item
    }
  }
  ctx.subscriptions.push(event,v.window.registerTreeDataProvider('shelfKR.list',provider),tabs.onDidChangeTabs(()=>event.fire()))
  const warn = msg=>v.window.showWarningMessage(msg)
  async function open(row) {
    const tab=findTab(row)
    if (!tab) {
      if (row.uri) return run('vscode.openWith',v.Uri.parse(row.uri),editor,{preview:false})
      return warn('이 탭은 닫혔습니다. 공식 대화를 편집기에 열고 목록에서 우클릭해 다시 연결하세요.')
    }
    if (active()===tab) return
    const group=tab.group
    if (!group.isActive) {
      const n=['First','Second','Third','Fourth','Fifth','Sixth','Seventh','Eighth'][group.viewColumn-1]
      if (!n) return warn('해당 편집기 그룹을 먼저 선택하세요.')
      await run('workbench.action.focus'+n+'EditorGroup')
    }
    for(let i=0;i<group.tabs.length && active()!==tab && tabs.activeTabGroup===group;i++)
      await run('workbench.action.nextEditorInGroup')
    if(active()!==tab) return warn('탭을 선택하지 못했습니다. 탭이 열려 있는지 확인하세요.')
  }
  async function handle(id,r) {
    if(id==='fresh') return run('chatgpt.newCodexPanel')
    if(id==='open') return open(r)
    if(id==='find') {
      const pick=await v.window.showQuickPick(rows.map(row=>({label:row.name,description:section(row),row})),{matchOnDescription:true})
      if(pick) return open(pick.row)
      return
    }
    if(id==='add'||id==='link') {
      const t=active()
      if(!accepts(t)) return warn('공식 Codex 대화를 편집기 탭으로 열어 주세요. 왼쪽 패널은 지원하지 않습니다.')
      if(rows.some(x=>x!==r && findTab(x)===t)) return warn('이미 등록한 탭입니다.')
      if(id==='add') {
        const name=(await v.window.showInputBox({prompt:'목록에 표시할 이름',value:t.label}))?.trim()
        if(!name) return
        r={name,id:require('crypto').randomUUID()}
        rows.push(r)
      }
      r.uri=resource(t)
      live.set(r.id,t)
    } else if(!rows.includes(r)) return
    else if(id==='pin') r.pin=!r.pin
    else if(id==='rename'||id==='group') {
      const key=id==='group'?'group':'name'
      const str=(await v.window.showInputBox({value:r[key]||'',prompt:key==='group'?'같은 이름은 같은 그룹입니다. 비우면 미분류로 이동합니다.':'표시 이름'}))?.trim()
      if(str===undefined || (!str && key==='name')) return
      if(key==='group' && str==='★ 고정') return warn('고정 전환 메뉴를 사용하세요.')
      r[key]=str
      if(key==='group') r.pin=false
    } else if(id==='remove') {
      rows.splice(rows.indexOf(r),1)
      live.delete(r.id)
    } else {
      const peers=rows.filter(x=>section(x)===section(r))
      const target=peers[peers.indexOf(r)+(id==='up'?-1:1)]
      if(!target) return
      const i=rows.indexOf(r), j=rows.indexOf(target)
      ;[rows[i],rows[j]]=[rows[j],rows[i]]
    }
    await ctx.workspaceState.update('items',rows)
    event.fire()
  }
  for(const {command} of require('./package.json').contributes.commands)
    ctx.subscriptions.push(v.commands.registerCommand(command,r=>handle(command.split('.')[1],r).catch(e=>warn('대화 서랍 · '+e.message))))
}
module.exports={activate}
