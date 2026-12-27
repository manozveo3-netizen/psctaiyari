import {build} from 'esbuild';
import {unlink} from 'node:fs/promises';
import assert from 'node:assert/strict';
const output=new URL('./mock-practice-ui-bundle.mjs',import.meta.url).pathname;
await build({entryPoints:['src/pages/Tests.jsx'],bundle:true,platform:'node',format:'esm',outfile:output,jsx:'automatic',packages:'external',plugins:[{name:'mock-fixtures',setup(b){
 b.onResolve({filter:/^react$|contexts\/AuthContext|lib\/supabase|^react-router-dom$/},a=>({path:a.path,namespace:'fixture'}));
 b.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({loader:'js',contents:path==='react'?`export const useEffect=()=>{};export const useMemo=fn=>fn();export function useState(initial){const i=globalThis.mockUI.si++;if(!(i in globalThis.mockUI.state))globalThis.mockUI.state[i]=initial;return [globalThis.mockUI.state[i],v=>{globalThis.mockUI.state[i]=typeof v==='function'?v(globalThis.mockUI.state[i]):v}]}export function useRef(initial){const i=globalThis.mockUI.ri++;return globalThis.mockUI.refs[i]??={current:initial}}`:path.includes('AuthContext')?`export const useAuth=()=>({user:{id:'student'},loading:false});`:path.includes('supabase')?`export const supabase={rpc:async(name,args)=>{globalThis.mockUI.calls.push({name,args});return name==='start_practice'?{data:{questions:Array.from({length:args.p_count},(_,i)=>({id:args.p_learning_unit_id+i,question_text:'Q'+i,question_options:[{id:'a',option_key:'A',option_text:'Yes'}]}))}}:{data:{marks:2,correct_answers:1,wrong_answers:0,skipped_answers:args.p_question_ids.length-1,correct_option_ids:{}}}}};`:`export const Link=()=>null;`}));
}}]});
try{
 const {default:Tests}=await import(output);
 const courses=[{id:'c1',title_ne:'Course One'},{id:'c2',title_ne:'Course Two'}];
 const units=[{id:'u1',title_ne:'One',quiz_topic_id:'t1',subject_id:'s1',available:10},{id:'u2',title_ne:'Two',quiz_topic_id:'t2',subject_id:'s2',available:10}];
 globalThis.mockUI={state:[courses,'','',[],false,false,50,'',false,null,{},0,null],refs:[],calls:[]};
 function render(){mockUI.si=0;mockUI.ri=0;return Tests();}
 function collect(node,fn,result=[]){if(Array.isArray(node)){node.forEach(n=>collect(n,fn,result));return result;}if(!node||typeof node!=='object')return result;if(fn(node))result.push(node);collect(node.props?.children,fn,result);return result;}
 const selects=tree=>collect(tree,n=>n.type==='select');
 const start=tree=>collect(tree,n=>n.type==='button'&&n.props.children==='Model Test सुरु गर्नुहोस् →')[0];
 let tree=render();assert.equal(selects(tree)[1].props.disabled,true);
 selects(tree)[0].props.onChange({target:{value:'c1'}});
 mockUI.state[3]=units;
 tree=render();selects(tree)[1].props.onChange({target:{value:'u2'}});
 mockUI.state[6]=2;tree=render();assert.equal(start(tree).props.disabled,false);
 await start(tree).props.onClick();tree=render();
 assert.equal(collect(tree,n=>n.props?.className==='card question').length,2);
 assert.deepEqual(mockUI.calls[0].args.p_learning_unit_id,'u2');
 const submit=collect(tree,n=>n.type==='button'&&n.props.children==='परीक्षा पेश गर्नुहोस्')[0];await submit.props.onClick();
 assert.equal(mockUI.calls[1].args.p_learning_unit_id,'u2');
 tree=render();collect(tree,n=>n.type==='button'&&n.props.children==='फेरि अभ्यास गर्नुहोस्')[0].props.onClick();
 tree=render();selects(tree)[1].props.onChange({target:{value:'all'}});mockUI.state[6]=4;tree=render();await start(tree).props.onClick();tree=render();
 assert.equal(collect(tree,n=>n.props?.className==='card question').length,4);
 assert.deepEqual(mockUI.calls.filter(c=>c.name==='start_practice').map(c=>c.args.p_learning_unit_id),['u2','u1','u2']);
 await collect(tree,n=>n.type==='button'&&n.props.children==='परीक्षा पेश गर्नुहोस्')[0].props.onClick();
 tree=render();collect(tree,n=>n.type==='button'&&n.props.children==='फेरि अभ्यास गर्नुहोस्')[0].props.onClick();
 tree=render();selects(tree)[0].props.onChange({target:{value:'c2'}});assert.equal(mockUI.state[2],'');assert.deepEqual(mockUI.state[3],[]);
 tree=render();assert.equal(selects(tree)[1].props.disabled,true);
 mockUI.state[3]=[{id:'u3',title_ne:'Unmapped',available:0}];mockUI.state[2]='all';tree=render();assert.equal(start(tree).props.disabled,true);
 console.log('PASS: Tests component dropdown gating, Single Unit/All Units start and submit, course reset, unmapped-unit guard');
}finally{await unlink(output);delete globalThis.mockUI;}
