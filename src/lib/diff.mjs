export function parseDiff(text) {
  let oldLine=0,newLine=0,inHunk=false;
  return String(text || '').split('\n').map((text,index)=>{
    const hunk=/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text);
    if(hunk){oldLine=Number(hunk[1]);newLine=Number(hunk[2]);inHunk=true;return {text,index,type:'hunk'};}
    if(!inHunk || text.startsWith('\\'))return {text,index,type:'meta'};
    if(text.startsWith('+'))return {text,index,type:'add',newLine:newLine++,side:'new'};
    if(text.startsWith('-'))return {text,index,type:'remove',oldLine:oldLine++,side:'old'};
    if(text.startsWith(' '))return {text,index,type:'context',oldLine:oldLine++,newLine:newLine++,side:'new'};
    return {text,index,type:'meta'};
  });
}
export function splitDiff(rows) {
  const pairs=[];
  for(let i=0;i<rows.length;){
    if(rows[i].type==='remove' || rows[i].type==='add'){
      const removed=[],added=[];
      while(i<rows.length && ['remove','add'].includes(rows[i].type)){
        (rows[i].type==='remove'?removed:added).push(rows[i++]);
      }
      for(let k=0;k<Math.max(removed.length,added.length);k++)pairs.push({left:removed[k],right:added[k]});
    }else {const row=rows[i++];pairs.push({left:row,right:row});}
  }
  return pairs;
}
