// Called inside a scoped transaction after locking the task row.
// Undefined is reserved for trusted internal/diagnostic callers. Managed
// manual execution and scheduling always pass null or an explicit review.
export async function retryReviewMatches(client,args,review){
 if(review===undefined)return true;
 const attempt=(await client.query('SELECT id,status FROM attempts WHERE organisation_id=$1 AND task_id=$2 ORDER BY generation DESC LIMIT 1',args)).rows[0];
 const schedule=(await client.query('SELECT id,state FROM execution_schedule WHERE organisation_id=$1 AND task_id=$2 ORDER BY created_at DESC,id LIMIT 1 FOR UPDATE',args)).rows[0];
 const attemptId=['failed','interrupted'].includes(attempt?.status)?attempt.id:null;
 const scheduleId=schedule?.state==='interrupted'?schedule.id:null;
 if(!attemptId&&!scheduleId)return review===null;
 return !!review&&typeof review==='object'&&review.attemptId===attemptId&&review.scheduleId===scheduleId;
}
