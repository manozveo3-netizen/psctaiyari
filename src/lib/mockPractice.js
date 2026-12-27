// Build scoped practice sets from the existing server-authorized practice RPCs.
export const ALL_UNITS = 'all';
export const MAX_MOCK_QUESTIONS = 50;
export const unitName = unit => [unit.code ? 'Unit '+unit.code : '', unit.title_ne || unit.title_en].filter(Boolean).join(' · ');

export function selectedUnits(units, unitId) {
 return unitId === ALL_UNITS ? units : units.filter(unit=>unit.id===unitId);
}

export function practiceArgs(courseId, unit) {
 if (!courseId || !unit.id || !unit.quiz_topic_id || !unit.subject_id) throw Error('Unit quiz mapping is incomplete.');
 return {p_course_id:courseId,p_subject_id:unit.subject_id,p_topic_id:unit.quiz_topic_id,p_learning_unit_id:unit.id};
}

// Guarantee at least one question from every selected unit; never silently omit one.
export function allocateQuestions(units, count) {
 if (!units.length || units.some(u=>!Number.isInteger(u.available)||u.available<1||!u.subject_id||!u.quiz_topic_id)) throw Error('Each selected unit must have available questions and a quiz topic.');
 const max=Math.min(MAX_MOCK_QUESTIONS,units.reduce((sum,u)=>sum+u.available,0));
 if (!Number.isInteger(count)||count<units.length||count>max) throw Error('Question count is outside the available range.');
 const allocations=units.map(unit=>({unit,count:1}));
 let remaining=count-units.length;
 while(remaining>0){
  for(const a of allocations){if(remaining&&a.count<a.unit.available){a.count++;remaining--;}}
 }
 return allocations;
}

export async function loadScopedQuestions(client,courseId,allocations) {
 const seen=new Set();
 const groups=[];
 for(const {unit,count} of allocations){
  const {data,error}=await client.rpc('start_practice',{...practiceArgs(courseId,unit),p_count:count});
  if(error)throw error;
  const rows=data?.questions||[];
  if(rows.length!==count||rows.some(q=>!q.id||seen.has(q.id)))throw Error('Question bank changed or overlapping units returned duplicate questions. Please check unit mappings and try again.');
  for(const q of rows)seen.add(q.id);
  groups.push({unit,questions:rows});
 }
 return groups;
}

export function submissionArgs(courseId,group,answers,elapsed,totalQuestions){
 const ids=group.questions.map(q=>q.id);
 return {...practiceArgs(courseId,group.unit),p_question_ids:ids,p_answers:Object.fromEntries(ids.filter(id=>answers[id]).map(id=>[id,answers[id]])),p_elapsed_seconds:Math.round(elapsed*ids.length/totalQuestions)};
}
