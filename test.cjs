const assert=require('node:assert/strict')
const commands={},g={tabs:[],isActive:true}
let tree,state,reply
const mock={commands:{registerCommand(k,f){commands[k.split('.')[1]]=f},executeCommand(k){assert.equal(k,'workbench.action.nextEditorInGroup');g.activeTab=g.tabs[(g.tabs.indexOf(g.activeTab)+1)%g.tabs.length]}},window:{tabGroups:{all:[g],activeTabGroup:g,onDidChangeTabs(){}},registerTreeDataProvider(k,p){tree=p},showInputBox(){return reply},showWarningMessage(m){throw Error(m)}},EventEmitter:class{fire(){}},TabInputWebview:class{}}
const loader=require('module'),orig=loader._load
loader._load=(k,...args)=>k==='vscode'?mock:orig(k,...args)
require('./extension').activate({workspaceState:{get(){return []},update(k,v){state=v}},subscriptions:[]})
;(async()=>{
for(reply of ['A','B','C']){
 g.activeTab={label:reply,input:Object.assign(new mock.TabInputWebview(),{viewType:'chatgpt.panel'}),group:g}
 g.tabs.push(g.activeTab)
 await commands.add()
}
const [a,b,c]=state
await commands.up(b)
assert.deepEqual(state,[b,a,c])
reply='포털'
await commands.group(a)
await commands.pin(c)
assert.equal(tree.getChildren()[0].name,'★ 고정')
await commands.open(a)
assert.equal(g.activeTab.label,'A')
await commands.remove(a)
assert.equal(state.length,2)
assert.equal(g.tabs.length,3)
console.log('mock tests passed')
})()
