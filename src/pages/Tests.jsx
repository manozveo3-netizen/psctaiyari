import {useEffect,useMemo,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {supabase} from '../lib/supabase';
import {useAuth} from '../contexts/AuthContext';
import {ALL_UNITS,MAX_MOCK_QUESTIONS,unitName,selectedUnits,practiceArgs,allocateQuestions,loadScopedQuestions,submissionArgs} from '../lib/mockPractice';

export default function Tests(){
 const {user,loading:authLoading}=useAuth();
 const [courses,setCourses]=useState([]),[courseId,setCourseId]=useState(''),[unitId,setUnitId]=useState('');
 const [units,setUnits]=useState([]),[loading,setLoading]=useState(true),[unitLoading,setUnitLoading]=useState(false);
 const [count,setCount]=useState(50),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [session,setSession]=useState(null),[answers,setAnswers]=useState({}),[seconds,setSeconds]=useState(0),[result,setResult]=useState(null);
 const started=useRef(false), submitting=useRef(false), answersRef=useRef({}), auto=useRef(false);
 const chosen=useMemo(()=>unitId?selectedUnits(units,unitId):[],[units,unitId]);
 const unavailable=chosen.filter(u=>!u.available||!u.quiz_topic_id||!u.subject_id);
 const max=Math.min(MAX_MOCK_QUESTIONS,chosen.reduce((n,u)=>n+u.available,0));
 const min=chosen.length;
 const ready=!!courseId&&!!unitId&&!unitLoading&&!!min&&!unavailable.length&&Number.isInteger(count)&&count>=min&&count<=max;
 const locked=busy||!!session;
 useEffect(()=>{
  let active=true;setCourses([]);setCourseId('');setUnitId('');setUnits([]);setSession(null);setResult(null);setError('');
  if(authLoading)return;
  if(!user){setLoading(false);return;}
  setLoading(true);
  (async()=>{try{
   const {data,error}=await supabase.from('course_enrollments').select('course_id,courses!inner(id,title_ne,title_en)').eq('user_id',user.id).eq('status','active').or('expires_at.is.null,expires_at.gt.'+new Date().toISOString()).eq('courses.status','published');
   if(error)throw error;
   if(active)setCourses([...new Map((data||[]).filter(row=>row.courses).map(row=>[row.course_id,row.courses])).values()]);
  }catch(e){if(active)setError(e.message);}finally{if(active)setLoading(false);}})();
  return()=>{active=false};
 },[user?.id,authLoading]);
 useEffect(()=>{
  let active=true;setUnits([]);
  if(!courseId||!user){setUnitLoading(false);return;}
  setUnitLoading(true);setError('');
  (async()=>{try{
   const {data,error}=await supabase.from('learning_units').select('id,code,title_ne,title_en,quiz_topic_id,sort_order').eq('course_id',courseId).eq('status','published').order('sort_order');
   if(error)throw error;
   const rows=data||[],topicIds=[...new Set(rows.map(u=>u.quiz_topic_id).filter(Boolean))];
   let topics=[];
   if(topicIds.length){
    const t=await supabase.from('topics').select('id,subject_id').in('id',topicIds).eq('active',true);
    if(t.error)throw t.error;topics=t.data||[];
   }
   const byTopic=new Map(topics.map(t=>[t.id,t.subject_id]));
   const scoped=await Promise.all(rows.map(async u=>{
    const unit={...u,subject_id:byTopic.get(u.quiz_topic_id)||null,available:0};
    if(!unit.subject_id)return unit;
    const {data,error}=await supabase.rpc('practice_available',practiceArgs(courseId,unit));
    if(error)throw error;return {...unit,available:Math.max(0,Number(data)||0)};
   }));
   if(active)setUnits(scoped);
  }catch(e){if(active)setError(e.message);}finally{if(active)setUnitLoading(false);}})();
  return()=>{active=false};
 },[courseId,user?.id]);
 useEffect(()=>{
  if(!chosen.length)return;
  setCount(Math.min(max,Math.max(min,unitId===ALL_UNITS?50:20)));
 },[unitId,units,max,min]);
 async function start(){
  if(!ready||started.current)return;started.current=true;setBusy(true);setError('');
  try{
   const allocations=allocateQuestions(chosen,count);
   const groups=await loadScopedQuestions(supabase,courseId,allocations);
   // Preserve the question/option images used by the existing practice page.
   for(const group of groups)group.questions=await Promise.all(group.questions.map(async q=>{
    const media=await Promise.all((q.question_media||[]).map(async m=>{
     const {data,error}=await supabase.storage.from(m.storage_bucket).createSignedUrl(m.storage_path,3600);
     return error||!data?.signedUrl?null:{...m,url:data.signedUrl};
    }));
    return {...q,question_media:media.filter(Boolean)};
   }));
   const total=groups.reduce((n,g)=>n+g.questions.length,0),duration=total*50;
   answersRef.current={};setAnswers({});setResult(null);auto.current=false;setSeconds(duration);
   setSession({courseId,groups,total,duration,deadline:Date.now()+duration*1000,title:unitId===ALL_UNITS?'All Units · Model Test':unitName(chosen[0])+' · Model Test'});
  }catch(e){setError(e.message);}finally{setBusy(false);started.current=false;}
 }
 function choose(qid,oid){if(!session||result||submitting.current||Date.now()>=session.deadline)return;answersRef.current={...answersRef.current,[qid]:oid};setAnswers(answersRef.current);}
 async function finish(){
  if(!session||result||submitting.current)return;submitting.current=true;setBusy(true);setError('');
  const snapshot={...answersRef.current},elapsed=Math.max(0,Math.min(session.duration,Math.round(session.duration-(session.deadline-Date.now())/1000)));
  const scores=[],failed=[];
  for(const group of session.groups){
   try{
    const {data,error}=await supabase.rpc('submit_practice',submissionArgs(session.courseId,group,snapshot,elapsed,session.total));
    if(error)throw error;
    if(!data)throw Error('No score returned.');
    scores.push({unit:group.unit,...data});
   }catch(e){failed.push({unit:group.unit,message:e.message});}
  }
  // Avoid duplicate practice-attempt rows if a failed network response was ambiguous.
  setResult({scores,failed});setBusy(false);submitting.current=false;
 }
 useEffect(()=>{
  if(!session||result)return;
  const tick=()=>{const remaining=Math.max(0,Math.ceil((session.deadline-Date.now())/1000));setSeconds(remaining);if(!remaining&&!auto.current){auto.current=true;finish();}};
  tick();const timer=setInterval(tick,1000);return()=>clearInterval(timer);
 },[session,result]);
 const questions=session?.groups.flatMap(g=>g.questions)||[];
 const score=result?.scores.reduce((sum,x)=>({correct:sum.correct+(Number(x.correct_answers)||0),wrong:sum.wrong+(Number(x.wrong_answers)||0),skipped:sum.skipped+(Number(x.skipped_answers)||0),marks:sum.marks+(Number(x.marks)||0),correctIds:{...sum.correctIds,...(x.correct_option_ids||{})}}),{correct:0,wrong:0,skipped:0,marks:0,correctIds:{}});

 return <section className="quiz-builder">
  <div className="pagehead"><div><p className="eyebrow">Mock Test</p><h1>Model Test अभ्यास</h1><p className="muted">Course छान्नुहोस्, त्यसपछि सबै वा कुनै एक Unit को परीक्षा दिनुहोस्।</p></div></div>
  <section className="card quiz-picker">
   {authLoading||loading?<p role="status">Courses लोड हुँदैछन्…</p>:!user?<p>Course अनुसार Model Test दिन <Link to="/login" state={{from:'/tests'}}>Login गर्नुहोस्</Link>।</p>:!courses.length?<p>सक्रिय Course छैन। <Link to="/courses">Courses हेर्नुहोस्</Link>।</p>:<>
    <div className="formgrid">
     <label>Select Course<select value={courseId} disabled={locked} onChange={e=>{setCourseId(e.target.value);setUnitId('');setUnits([]);setError('');}}><option value="">Select Course</option>{courses.map(c=><option key={c.id} value={c.id}>{c.title_ne||c.title_en}</option>)}</select></label>
     <label>Select Unit<select value={unitId} disabled={!courseId||unitLoading||locked||!units.length} onChange={e=>{setUnitId(e.target.value);setError('');}}><option value="">Select Unit</option>{units.length>0&&<option value={ALL_UNITS}>All Units (Complete Model Test)</option>}{units.map(u=><option key={u.id} value={u.id}>{unitName(u)} ({u.available} प्रश्न)</option>)}</select></label>
     <label>प्रश्न संख्या<input type="number" value={count} min={Math.max(1,min)} max={Math.max(1,max)} disabled={locked||!chosen.length||!!unavailable.length} onChange={e=>setCount(Number(e.target.value))}/></label>
     <button className="btn" disabled={!ready||locked} onClick={start}>{busy&&!session?'प्रश्न तयार हुँदैछन्…':'Model Test सुरु गर्नुहोस् →'}</button>
    </div>
    {unitLoading&&<p role="status">Units र प्रश्नहरू लोड हुँदैछन्…</p>}
    {courseId&&!unitLoading&&!units.length&&!error&&<p>यस course मा प्रकाशित Units छैनन्।</p>}
    {!!unavailable.length&&<p className="notice" role="status">यी Units मा प्रश्न वा Quiz Topic mapping उपलब्ध छैन: {unavailable.map(unitName).join(', ')}। यी Units तयार भएपछि मात्रै पूरै test दिन मिल्छ।</p>}
    {ready&&<p className="quiz-availability">{count} प्रश्न · {Math.ceil(count*50/60)} मिनेट · {chosen.length} Unit{chosen.length>1?'s':''} को प्रश्न बैंकबाट तयार गरिने अभ्यास।</p>}
   </>}
   {error&&<p className="notice" role="alert">{error}</p>}
  </section>
  {session&&<div className="quiz-practice">
   <div className="section-heading"><h2>{session.title}</h2>{!result&&<span className="timer">◷ {Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</span>}</div>
   {questions.map((q,i)=><article className="card question" key={q.id}>
    <small>प्रश्न {i+1} / {session.total}</small><h2>{q.question_text}</h2>
    {(q.question_media||[]).filter(m=>!m.option_id).map(m=><img key={m.id} className="question-media" src={m.url} alt={m.alt_text||'प्रश्नको चित्र'} loading="lazy"/>)}
    <div className="options">{[...(q.question_options||[])].sort((a,b)=>a.option_key.localeCompare(b.option_key)).map(o=><button key={o.id} disabled={busy||!!result||seconds===0} aria-pressed={answers[q.id]===o.id} className={result&&score.correctIds[q.id]?(o.id===score.correctIds[q.id]?'correct':answers[q.id]===o.id?'wrong':''):answers[q.id]===o.id?'selected':''} onClick={()=>choose(q.id,o.id)}><b>{o.option_key}</b><span>{o.option_text}{(q.question_media||[]).filter(m=>m.option_id===o.id).map(m=><img key={m.id} className="option-media" src={m.url} alt={m.alt_text||'विकल्पको चित्र'} loading="lazy"/>)}</span></button>)}</div>
    {result&&score.correctIds[q.id]&&q.explanation&&<p className="quiz-explanation">{q.explanation}</p>}
   </article>)}
   {result?<section className="card quiz-score"><h2>{result.failed.length?'आंशिक नतिजा':'Model Test नतिजा'}</h2><p>प्राप्त अंक: {score.marks} · सही: {score.correct} · गलत: {score.wrong} · छुटेका: {score.skipped}</p>{result.failed.map(f=><p key={f.unit.id} role="alert">{unitName(f.unit)} को नतिजा सुरक्षित भएको पुष्टि भएन: {f.message}</p>)}<button className="btn" onClick={()=>{setSession(null);setResult(null);setAnswers({});}}>फेरि अभ्यास गर्नुहोस्</button></section>:<section className="card submit-panel"><p>{Object.keys(answers).length}/{session.total} उत्तर दिइयो</p><button className="btn" disabled={busy} onClick={finish}>{busy?'नतिजा तयार हुँदैछ…':'परीक्षा पेश गर्नुहोस्'}</button></section>}
  </div>}
  <PublishedTests/>
 </section>
}

// Preserve existing staff-authored exams and public demos instead of breaking old test URLs.
function PublishedTests(){
 const [tests,setTests]=useState([]),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 useEffect(()=>{let active=true;supabase.from('tests').select('*,exam_levels(name_ne,name_en),subjects(name_ne,name_en)').eq('is_published',true).order('created_at',{ascending:false}).then(({data,error})=>{if(!active)return;if(error)setError(error.message);else setTests(data||[]);setLoading(false);});return()=>{active=false};},[]);
 return <details className="card" style={{marginTop:18}}><summary>Published Model Tests / Demo Tests</summary>{loading&&<p role="status">लोड हुँदैछन्…</p>}{error&&<p role="alert">{error}</p>}<div className="cards">{tests.map(x=><article className="card" key={x.id}><span className="pill">{x.test_type}</span><h2>{x.title}</h2><p>{x.exam_levels?.name_ne} {x.subjects?.name_ne&&'• '+x.subjects.name_ne}</p><p>{x.total_questions} प्रश्न · {x.duration_minutes||'—'} मिनेट</p><Link className="btn" to={'/test/'+x.id}>Mock Test सुरु गर्नुहोस्</Link></article>)}</div>{!loading&&!error&&!tests.length&&<p>अहिलेसम्म प्रकाशित Mock Test छैन।</p>}</details>;
}
