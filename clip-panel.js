// LUNA publishes a timeline range and selected playlists, rather than a selected clip UID.
function hasClipRange(session, track, lane) {
  if (!lane || !session || !track) return false;
  const ctx = session.context, tracks = ctx.selectionTracks.value, lanes = ctx.selectionPlaylists.value;
  return tracks?.length === 1 && tracks[0] === track.id && lanes?.length === 1 && lanes[0] === lane.id &&
    ctx.selectionStop.value > ctx.selectionStart.value &&
    (track.trackType.value !== 'instrument' || ctx.focus.value === 'timeline');
}

function selectedClipSegment(session, track, lane) {
  if (!hasClipRange(session,track,lane) || session.playlistFor(track) !== lane) return;
  const start = session.context.selectionStart.value, stop = session.context.selectionStop.value;
  const matches = lane.compiledClips.items.filter(seg => seg.start.value === start && seg.stop.value === stop);
  const type=track.trackType.value==='instrument'?'midi':'audio';
  if (matches.length === 1 && lane.clips.byId(matches[0].clipUid.value)?.clipType.value === type) return matches[0];
}

function createClipPanel({bindPicker, closePicker, schedule}) {
  const el = id => document.getElementById(id), root = el('clip-panel'), name = el('clip-name');
  let session, track, lane, client, segment, clip, source, analysis, busy, aligned, editName;
  let laneOff = [], clipOff = [], sourceOff = [], quantities = [], gesture, selectionEdit;
  let midi,notesReady=false,transpose=0,velocityScale=100;
  const dispose = subs => { while (subs.length) subs.pop()(); };
  const node = (tag,text) => Object.assign(document.createElement(tag),{textContent:text ?? ''});
  const timeline = () => session.musical.timeline;
  const selected = () => selectedClipSegment(session,track,lane);
  function report(error) { el('clip-error').textContent = error?.message || ''; el('clip-error').hidden = !error; }
  function available(target) {return target && segment === target && selected() === target && lane.clips.byId(target.clipUid.value) === clip && !busy;}
  async function change(target, operation) {
    if (!available(target)) return;
    const token = {};
    busy = token; report(); schedule();
    try { await operation(); }
    catch (err) { if (segment === target) report(err); }
    finally { if (busy === token) busy = null; schedule(); }
  }
  function addPicker(id, parent, title, commit) {
    const box = node('div'), button = node('button'), list = node('div');
    box.className = 'picker';button.id = id;button.className = 'picker-trigger';button.type='button';
    button.setAttribute('aria-label',title);button.setAttribute('aria-expanded','false');
    list.className='picker-list';list.id=id+'-list';list.hidden=true;list.setAttribute('role','group');list.setAttribute('aria-label',title);
    button.setAttribute('aria-controls',list.id); box.append(button,list);parent.append(box);
    return bindPicker(id,()=>segment,(target,_,v)=>change(target,()=>commit(v)));
  }
  function stack(parent, caption) {
    const box=node('div'); box.className='clip-stack'; box.append(node('small',caption)); parent.append(box); return box;
  }
  function cancelGesture() {
    if (!gesture) return;
    const drag=gesture, {input,pointer}=drag;
    gesture=null;input.readOnly=true;
    clearTimeout(drag.timer);
    if(busy===drag && !drag.writing) busy=null;
    if (pointer!=null && input.hasPointerCapture(pointer)) input.releasePointerCapture(pointer);
    if (document.activeElement===input) input.blur();
  }
  // Keep only the newest pending mouse position while the engine acknowledges an edit.
  async function sendDrag(drag) {
    clearTimeout(drag.timer);
    drag.timer=null;
    if(drag.writing || gesture!==drag)return;
    if((selected()!==drag.target && !drag.fadeSelection?.matches()) || clip!==drag.clip || (busy && busy!==drag)){
      cancelGesture();schedule();return;
    }
    if(drag.value!==drag.sent){
      busy=drag;drag.writing=true;drag.sent=drag.value;drag.lastWrite=performance.now();
      try {await drag.write(drag.sent);}
      catch(error){if(gesture===drag){drag.value=drag.sent;drag.released=true;report(error);}}
      finally {drag.writing=false;if(gesture!==drag && busy===drag)busy=null;schedule();}
    }
    if(gesture!==drag)return;
    if(drag.value!==drag.sent) queueDrag(drag);
    else if(drag.released){
      drag.writing=true;
      try {await drag.fadeSelection?.restore();}
      catch(error){if(gesture===drag)report(error);}
      finally {
        drag.writing=false;
        if(gesture===drag)cancelGesture();
        if(busy===drag)busy=null;
        schedule();
      }
    }
  }
  function queueDrag(drag) {
    if(drag.writing || drag.timer!=null)return;
    const delay=drag.released?0:Math.max(0,45-(performance.now()-drag.lastWrite));
    drag.timer=setTimeout(()=>void sendDrag(drag),delay);
  }

  function finishPointer(){
    if(gesture?.pointer==null || gesture.released)return;
    gesture.released=true;
    void sendDrag(gesture);
  }
  window.addEventListener('blur',finishPointer);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)finishPointer();});

  function quantity(parent, id, title, spec) {
    const input=node('input');input.type='text';input.id='clip-'+id;input.readOnly=true;
    input.setAttribute('aria-label',title);input.title=title+' · Drag to adjust, double-click to type'+(spec.reset!=null?', Option-click to reset':'');
    parent.append(input);
    const format = spec.format || (v=>v.toFixed(spec.decimals ?? 0));
    function apply(target, value) {
      const min=typeof spec.min==='function'?spec.min():spec.min ?? -Infinity;
      const max=typeof spec.max==='function'?spec.max():spec.max ?? Infinity;
      if (!Number.isFinite(value) || value<min || value>max) {report(new Error('Enter a valid '+title.toLowerCase()+'.'));schedule();return;}
      const n=spec.decimals!=null?Number(value.toFixed(spec.decimals)):value;
      if(n!==spec.read()) void change(target,()=>spec.write(n));
      schedule();
    }
    input.onpointerdown=e=>{
      if(e.button!==0 || !input.readOnly || !available(segment)) return;
      e.preventDefault();cancelGesture();const start=spec.read();
      if(e.altKey && spec.reset!=null){apply(segment,spec.reset);return;}
      report();
      gesture={input,target:segment,clip,pointer:e.pointerId,y:e.clientY,value:start,sent:start,
        write:spec.write,lastWrite:-Infinity};
      input.setPointerCapture(e.pointerId);
    };
    function updatePosition(e){
      if(gesture?.input!==input || gesture.pointer!==e.pointerId || gesture.released)return;
      if(gesture.y==null && !(e.buttons & 1)){finishPointer();return;}
      if(e.clientX<0 || e.clientX>=innerWidth || e.clientY<0 || e.clientY>=innerHeight){
        gesture.y=null;
        return;
      }
      const delta=gesture.y==null?0:Math.trunc((gesture.y-e.clientY)/3);
      if(gesture.y==null)gesture.y=e.clientY;
      if(!delta)return;
      const min=typeof spec.min==='function'?spec.min():spec.min ?? -Infinity;
      const max=typeof spec.max==='function'?spec.max():spec.max ?? Infinity;
      const value=Math.max(min,Math.min(max,gesture.value+delta*spec.step));
      gesture.y=value===min || value===max?e.clientY:gesture.y-delta*3;
      gesture.value=spec.decimals==null?value:Number(value.toFixed(spec.decimals));
      input.value=format(gesture.value);
      if(gesture.value!==gesture.sent)queueDrag(gesture);
    }
    input.onpointermove=updatePosition;
    const endPointer=e=>{
      if(gesture?.input===input && gesture.pointer===e.pointerId)finishPointer();
    };
    input.onpointerup=input.onpointercancel=input.onlostpointercapture=endPointer;
    input.ondblclick=()=>{if(!available(segment))return;cancelGesture();gesture={input,target:segment};input.readOnly=false;
      input.value=format(spec.read());input.focus();input.select();};
    input.onkeydown=e=>{
      if(input.readOnly || !['Escape','Enter'].includes(e.key))return;
      e.preventDefault();e.stopPropagation();if(e.key==='Escape'){cancelGesture();schedule();}else input.blur();
    };
    input.onblur=()=>{
      if(gesture?.input!==input || input.readOnly)return;
      const {target}=gesture, raw=input.value.trim();gesture=null;input.readOnly=true;
      if(available(target))apply(target,spec.parse?spec.parse(raw):raw?Number(raw):NaN);
    };
    const section=input.closest('[data-clip-kind]');
    quantities.push(()=>{if(section?.hidden)return;const v=spec.read();input.disabled=(!!busy && busy.input!==input) || !Number.isFinite(v) || spec.disabled?.()===true;
      if(gesture?.input!==input)input.value=Number.isFinite(v)?format(v):'—';});
  }
  const whole = () => segment.start.value===clip.start.value && segment.stop.value===clip.stop.value;
  function parsePosition(raw) {
    const m=/^(\d+)\s*[|.]\s*(\d+)\s*[|.]\s*(\d{1,3})$/.exec(raw);
    if(!m || +m[1]<1 || +m[2]<1 || +m[3]>=960)return NaN;
    const t=timeline().tickAt({bar:+m[1],beat:+m[2],tick:+m[3]*Luna.TICKS_PER_DISPLAY_TICK});
    const b=timeline().barBeat(t);return b.bar===+m[1] && b.beat===+m[2]?t:NaN;
  }
  // Native fade and position commands can select their edit range before the next model push.
  // Follow those specific ranges during our command. An unrelated selection cancels the follow.
  async function keepClipSelection(editRange, operation, {moved=false,fadeSide}={}) {
    const s=session,t=track,l=lane,a=clip,ctx=s.context,original=segment;
    const start=original.start.value,stop=original.stop.value;
    const sameRange=(lo,hi)=>ctx.selectionStart.value===lo && ctx.selectionStop.value===hi;
    function editingFade(){
      const fade=fadeSide && original['fade'+fadeSide].value;
      const ids=ctx.property('selection_fades').value;
      return fade && ids?.length===1 && ids[0]===fade.uid && sameRange(fade.start,fade.stop);
    }
    const drag=fadeSide && gesture?.pointer!=null ? gesture : undefined;
    const previousRange=[ctx.selectionStart.value,ctx.selectionStop.value];
    const matches=()=>session===s && track===t && lane===l && ctx.selectionTracks.value?.length===1 &&
      ctx.selectionTracks.value[0]===t.id && ctx.selectionPlaylists.value?.length===1 &&
      ctx.selectionPlaylists.value[0]===l.id && (sameRange(start,stop) || sameRange(...editRange) || editingFade() || (drag && sameRange(...previousRange)));
    const guard={matches};
    if(drag){
      // While scrubbing, allow the host to keep its native fade selection. Repeatedly
      // selecting the entire clip between moves redraws the arrangement twice per edit.
      drag.fadeSelection={matches,restore:async()=>{
        await ctx.refreshSelection();
        if(gesture===drag && matches() && l.clips.byId(a.id)===a &&
           original.clipUid.value===a.id && (!sameRange(start,stop) || editingFade()))
          await s.selectTimeline({tracks:[t],startTick:start,stopTick:stop});
      }};
    }
    selectionEdit=guard;
    try {
      const landed=await operation();
      if(drag)return;
      await ctx.refreshSelection();
      if(selectionEdit!==guard || !matches() || (!moved && !l.clips.byId(a.id)))return;
      const [lo,hi]=moved?editRange:[start,stop];
      const uid=landed?.clipUid?.value ?? a.id;
      const find=()=>l.compiledClips.items.find(seg=>seg.clipUid.value===uid && seg.start.value===lo && seg.stop.value===hi);
      if(!find())await l.compiledClips.reload();
      if(selectionEdit!==guard || !matches() || !find())return;
      if(!sameRange(lo,hi) || editingFade())await s.selectTimeline({tracks:[t],startTick:lo,stopTick:hi});
      if(selectionEdit===guard && selected()===find() && gesture?.target===original && gesture.pointer!=null){
        watchSegment(find(),true);
        gesture.target=segment;gesture.clip=clip;
      }
    } finally {
      if(selectionEdit===guard)selectionEdit=null;
      schedule();
    }
  }
  async function moveStart(value) {
    const s=session,t=track,l=lane,original=segment,a=clip,ctx=s.context;
    const drag=gesture,from=original.start.value,to=original.stop.value;
    const knownIds=new Set(l.clips.items.map(item=>item.id));
    const sourceId=a.sourceUid.value;
    const guard={matches:()=>session===s && track===t && lane===l &&
      ctx.selectionTracks.value?.length===1 && ctx.selectionTracks.value[0]===t.id &&
      ctx.selectionPlaylists.value?.length===1 && ctx.selectionPlaylists.value[0]===l.id};
    selectionEdit=guard;
    try {
      // Move only the visible piece. LUNA selects its actual new range, including any
      // change in tick length for a time-based clip crossing a tempo change.
      await ctx.run('move_clips',{context_type:'main',playlist_uid:[l.id],start:from,stop:to,location:value});
      const destination=()=>{
        if(selectionEdit!==guard || !guard.matches())return;
        const next=selected();
        if(!next || next.start.value!==value)return;
        const uid=next.clipUid.value;
        if(uid===a.id || (!knownIds.has(uid) && l.clips.byId(uid)?.sourceUid.value===sourceId))return next;
      };
      // The command reply and even a prompt reload can precede the new compiled
      // segment. Keep pointer capture while the model catches up with the selection.
      const started=performance.now();
      let next=destination(), refreshed=false;
      while(!next && selectionEdit===guard && guard.matches()){
        const selectedStart=ctx.selectionStart.value;
        if(selectedStart!==from && selectedStart!==value)break;
        const elapsed=performance.now()-started;
        if(elapsed>=2000)break;
        if(!refreshed && elapsed>=150){
          refreshed=true;
          await Promise.all([ctx.refreshSelection(),l.compiledClips.reload(),l.clips.membersReady()]);
        }else{
          await new Promise(resolve=>setTimeout(resolve,16));
        }
        next=destination();
      }
      if(next && drag?.pointer!=null && gesture===drag){
        watchSegment(next,true);
        drag.target=next;drag.clip=clip;
      }else if(!next && drag && gesture===drag){
        cancelGesture();
      }
    } finally {
      if(selectionEdit===guard)selectionEdit=null;
      schedule();
    }
  }
  function reposition(value, move) {
    if(move)return moveStart(value);
    const start=segment.start.value;
    if(value<=start)throw Error('End must follow start.');
    return keepClipSelection([start,value],()=>clip.trim(start,value),{moved:true});
  }
  for(const [id,label,move] of [['start','Start',true],['end','End',false]]){
    quantity(stack(el('clip-time'),label),id,label+' in bars, beats and ticks',{
      read:()=>segment[move?'start':'stop'].value,format:v=>timeline().formatBarBeat(v),parse:parsePosition,
      disabled:()=>!move && !whole(),min:()=>move?0:segment.start.value+1,step:Luna.TICKS_PER_DISPLAY_TICK,write:v=>reposition(v,move)});
  }
  const length=node('output');stack(el('clip-time'),'Length').append(length);
  quantity(stack(el('clip-levels'),'Gain · dB'),'gain','Clip gain in decibels',{
    read:()=>clip.gain.value,decimals:1,min:-144,max:48,step:0.1,reset:0,
    write:v=>client.raw.post('/tools/clips/set_clip_gain',{session_id:session.property('session_id').value,clip_id:clip.property('clip_id').value,gain:v})});
  quantity(stack(el('clip-levels'),'Pitch · st'),'pitch','Clip pitch in semitones',{
    read:()=>12*Math.log2(clip.property('pitch').value),decimals:1,step:.1,reset:0,
    write:v=>clip.property('pitch').set(2**(v/12))});
  const shapeViews=[];
  for(const row of ['Length · ms','Shape','Curve']){
    el('clip-fades').append(node('span',row));
    for(const side of ['In','Out']){
      const id='fade-'+side.toLowerCase(), fade=()=>segment['fade'+side].value;
      function changeCurve(options) {
        const current=fade();
        return keepClipSelection([current.start,current.stop],()=>session.setFadeCurve([current],options),{fadeSide:side});
      }
      const editable=()=>whole() && segment.reportsFades.value && !fade()?.crossfade;
      if(row==='Shape'){
        const render=addPicker(id+'-shape',el('clip-fades'),'Fade '+side+' shape',v=>changeCurve({shape:v}));
        shapeViews.push(()=>render(fade()?.shape,[['equal_power','Equal power'],['linear','Equal gain']],!!busy || !editable() || !fade()));
      }else if(row==='Curve'){
        quantity(el('clip-fades'),id+'-curve','Fade '+side+' curvature',{read:()=>fade()?.curvature,
          disabled:()=>!editable(),min:-1,max:1,step:.01,decimals:3,reset:0,write:v=>{
            const f=fade();
            // The native command interprets integer JSON tokens as a different type at ±1.
            return keepClipSelection([f.start,f.stop],()=>session.context.run('change_fade_curvature',{
              fades:[f.uid],fade_curvature:Luna.float(v),initial_curvature_values:[Luna.float(0)]
            }),{fadeSide:side});
          }});
      }else{
        quantity(el('clip-fades'),id,'Fade '+side+' milliseconds',{read:()=>{
          if(!timeline().tempoLoaded)return;const f=fade();return f?(timeline().seconds(f.stop)-timeline().seconds(f.start))*1000:0;
        },min:0,max:()=>duration()*1000,step:1,decimals:1,reset:0,disabled:()=>!editable(),write:ms=>{
          const existing=fade();
          if(ms===0){
            if(existing)return keepClipSelection([existing.start,existing.stop],()=>clip['removeFade'+side](),{fadeSide:side});
            return;
          }
          const edge=side==='In'?segment.start.value:segment.stop.value;
          const end=timeline().tickAtSeconds(timeline().seconds(edge)+(side==='In'?ms:-ms)/1000);
          const ticks=Math.max(1,Math.round(Math.abs(end-edge)));
          const bounds=side==='In'?[edge,edge+ticks]:[edge-ticks,edge];
          return keepClipSelection(bounds,()=>clip['setFade'+side](ticks,existing?{}:{shape:'equal_power'}),{fadeSide:side});
        }});
      }
    }
  }
  function duration(){return timeline().tempoLoaded?timeline().seconds(segment.stop.value)-timeline().seconds(segment.start.value):NaN;}
  function contextCommand(cmd,extra) {
    return session.context.run(cmd,{context_type:'main',start:segment.start.value,
      stop:segment.stop.value,track_uid:[track.id],...extra});
  }
  const warpPicker = bindPicker('clip-warp', () => ({segment,clip}), (target,_,algorithm) => {
    if (target.clip === clip) return change(target.segment, () => SelectionInspector.setClipWarp(session,track,target.clip,algorithm));
  });
  const candidatePicker=addPicker('candidate',el('candidate-field'),'Tempo candidate',v=>clip.property('tempo_candidate').set(Number(v)));
  const divisions=[['unknown','Off'],['bar','Bar'],...['2','4','8','16','32','64'].map(n=>['1_'+n,'1/'+n])];
  const modifiers=[['normal','Straight'],['dotted','Dotted'],['triplet','Triplet']];
  const quant={grid:'1_4',modifier:'normal',follow:false,swing:0,strength:100,range:100};
  function effectiveGrid(){
    if(!quant.follow)return {grid:quant.grid,modifier:quant.modifier};
    const ctx=session.context;
    const tick=segment.start.value;
    const signatures=session.musical.timeSignatures.items.filter(sig=>sig.tick.value<=tick);
    const signature=signatures.sort((a,b)=>b.tick.value-a.tick.value)[0];
    return SelectionInspector.snapGrid({
      enabled:ctx.gridEnable.value, grid:ctx.grid.value, modifier:ctx.property('grid_modifier').value,
      adaptive:ctx.property('grid_adaptive').value, quarterPixels:ctx.pixelsPerTick.value*Luna.TICKS_PER_BEAT,
      denominator:signature?.denominator.value ?? 4
    });
  }
  const gridPicker=addPicker('clip-grid',el('grid-field'),'Quantize grid',value=>{
    quant.follow=value==='snap';
    if(!quant.follow)quant.grid=value;
  });
  const modifierPicker=addPicker('clip-modifier',el('modifier-field'),'Grid modifier',value=>{quant.modifier=value;});
  for(const [key,label,reset] of [['swing','Swing',0],['strength','Strength',100],['range','Range',100]]){
    quantity(stack(el('clip-quantities'),label+' %'),key,label+' percent',{read:()=>quant[key],
      min:0,max:100,step:1,decimals:0,reset,write:v=>{quant[key]=v;}});
  }
  quantity(stack(el('note-edits'),'Transpose · st'),'transpose','Transpose in semitones',{
    read:()=>transpose,min:-24,max:24,step:1,decimals:0,reset:0,write:value=>{transpose=value;}});
  quantity(stack(el('note-edits'),'Velocity scale · %'),'velocity-scale','Velocity scale percent',{
    read:()=>velocityScale,min:1,max:200,step:1,decimals:0,reset:100,write:value=>{velocityScale=value;}});
  function visibleNotes(){
    if(!notesReady)return [];
    const base=clip.start.value,lo=segment.start.value-base,hi=segment.stop.value-base;
    return midi.notes.items.filter(note=>note.startTick>=lo && note.startTick<hi);
  }
  function renderNotes(){
    const notes=visibleNotes();
    let low=128,high=-1;
    for(const note of notes){low=Math.min(low,note.pitch);high=Math.max(high,note.pitch);}
    const pitchName=p=>['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'][p%12]+(Math.floor(p/12)-1);
    el('note-range').textContent=notesReady ? notes.length+' '+(notes.length===1?'note':'notes')+
      (notes.length?' · '+pitchName(low)+(low!==high?' – '+pitchName(high):''):'') : 'Reading notes…';
    el('clip-apply').disabled=!!busy || !notes.length || (!transpose && velocityScale===100);
  }
  async function withSelectedNotes(operation){
    const notes=visibleNotes();
    if(!notes.length)return;
    const s=session,t=track,l=lane,table=midi,ctx=s.context;
    const lo=segment.start.value,hi=segment.stop.value,base=clip.start.value;
    const rows=notes.map(n=>[n.pitch,base+n.startTick,base+(n.stopTick??n.startTick),n.rowid]);
    const ids=new Set(notes.map(n=>n.rowid));
    const firstTick=rows.reduce((v,row)=>Math.min(v,row[1]),Infinity);
    const lastTick=rows.reduce((v,row)=>Math.max(v,row[2]),-Infinity);
    const sameLane=()=>session===s && track===t && lane===l && ctx.selectionTracks.value?.length===1 &&
      ctx.selectionTracks.value[0]===t.id && ctx.selectionPlaylists.value?.length===1 && ctx.selectionPlaylists.value[0]===l.id;
    const ourNotes=()=>{
      const groups=ctx.selectionNotes.value;
      return groups?.length===1 && groups[0].playlist_uid===l.id && groups[0].notes?.length===ids.size &&
        groups[0].notes.every(row=>ids.has(row[3]));
    };
    const guard={matches:()=>sameLane() && (ctx.focus.value==='notes' ||
      (ctx.selectionStart.value===lo && ctx.selectionStop.value===hi))};
    selectionEdit=guard;
    try{
      // LUNA needs an explicit note selection before opening a batch transaction.
      await ctx.selectNotes(l.id,rows);
      if(selectionEdit!==guard || !sameLane() || !ourNotes())return;
      await operation(s,table,notes);
      if(midi===table)await table.refresh();
    }finally{
      try{
        // Quantize can consume the note selection even when there is nothing to move.
        const group=ctx.selectionNotes.value?.[0];
        const consumed=group?.playlist_uid===l.id && group.notes?.length===0 &&
          ctx.selectionStart.value===firstTick && ctx.selectionStop.value===lastTick;
        if(selectionEdit===guard && sameLane() && ctx.focus.value==='notes' && (ourNotes() || consumed))
          await s.selectTimeline({tracks:[t],startTick:lo,stopTick:hi});
      }finally{if(selectionEdit===guard)selectionEdit=null;schedule();}
    }
  }
  function applyNotes(){
    const shift=transpose,scale=velocityScale;
    if(!shift && scale===100)return;
    return withSelectedNotes(async(s,table,notes)=>{
      await s.transaction('Apply to MIDI notes',async()=>{
        if(scale!==100)await table.setVelocities(notes.map(n=>({note:n,velocity:Math.max(1,Math.min(127,Math.round(n.velocity*scale/100)))})));
        if(shift)await s.context.midiOperation({type:'transpose',semitones:shift});
      });
      if(midi===table){transpose=0;velocityScale=100;}
    });
  }
  function quantizeClip(){
    const grid=effectiveGrid();
    const settings={grid:grid.grid,grid_modifier:grid.modifier,follow_snap:quant.follow,
      quantize_strength:Luna.float(quant.strength/100),quantize_swing:Luna.float(quant.swing/100),
      [midi?'quantize_midi_range':'quantize_audio_range']:Luna.float(quant.range/100)};
    const apply=()=>contextCommand('edit_quantize',{quantize_settings:settings,apply:true,apply_restore:false,is_undoable:true,settings:true});
    return midi?withSelectedNotes(apply):apply();
  }
  const candidates=()=>analysis?.tempo ?? [];
  const index=()=>clip.property('tempo_candidate').value ?? 0;
  const selectedTempo=()=>candidates()[index()]?.bpm;
  const alignKey=()=>[clip.id,index(),segment.start.value,segment.stop.value,timeline().tempoLoaded && timeline().tempoAt(segment.start.value),
    ...clip.warps.markers.map(w=>[w.start,w.sourceStart].join('/'))].join('|');
  for(const [id,action] of Object.entries({
    apply:applyNotes,
    mute:()=>clip.setMuted(!clip.muted.value),
    reset:()=>clip.warps.removeTimeStretch(),
    align:async()=>{const original=segment;await contextCommand('align_clip_to_tempo',{playlist_uid:lane.id,tempo_index:index()});if(segment===original) aligned=alignKey();},
    'set-tempo':()=>session.musical.setTempo(selectedTempo(),0),
    quantize:quantizeClip
  }))el('clip-'+id).onclick=()=>change(segment,action);

  name.ondblclick=()=>{if(!available(segment))return;editName=segment;name.readOnly=false;name.focus();name.select();};
  name.onkeydown=e=>{if(!editName || !['Enter','Escape'].includes(e.key))return;e.preventDefault();e.stopPropagation();
    if(e.key==='Escape')editName=null;name.blur();};
  name.onblur=()=>{const target=editName,value=name.value.trim();editName=null;name.readOnly=true;
    if(value && available(target) && value!==clip.name.value)void change(target,()=>clip.name.set(value));else schedule();};
  // WebKit can select text inside a readonly input even when user-select is none.
  document.addEventListener('mousedown',e=>{if(e.target.matches('input[readonly]'))e.preventDefault();});
  document.addEventListener('keydown',e=>{
    if((e.metaKey || e.ctrlKey) && e.key.toLowerCase()==='a' && !e.target.matches('input:not([readonly]):enabled,textarea:enabled,[contenteditable=true]')){
      e.preventDefault();e.stopPropagation();window.getSelection()?.removeAllRanges();
    }
  },true);

  function watchSource(uid){
    if(uid===source?.id)return;
    dispose(sourceOff);source?.dispose();source=undefined;analysis=undefined;
    const pkg=session?.sessionPackageUid.value;
    if(!uid || !pkg)return;
    const next=source=new Luna.AudioSource(client,'/workspace/sessions/'+pkg+'/audio/'+uid);
    SelectionInspector.watch(next,sourceOff,schedule);
    for(const prop of [next.name,next.stemFormat,next.sampleRate])sourceOff.push(prop.onChange(schedule));
    analysis={};
    for(const [kind,field] of [['tempo','candidates'],['instrument','instrument']]){
      const entry=next.analysis[kind], watch=entry.watch();
      let revision=0, lastDigest;
      async function refresh(){
        const digest=entry.md5.value;
        if(source!==next || (revision && digest===lastDigest))return;
        lastDigest=digest;
        const token=++revision;
        const result=await entry.read().catch(()=>undefined);
        if(source===next && revision===token){
          analysis[kind]=result?.[field];
          schedule();
        }
      }
      // Register after the initial metadata load, then read its current value. A
      // delayed notification for that same digest must not fetch the payload twice.
      sourceOff.push(watch.release);
      const start=()=>{
        if(source!==next)return;
        sourceOff.push(entry.md5.onChange(refresh));
        void refresh();
      };
      watch.ready.then(start,start);
    }
  }
  function watchSegment(next,keepDrag=false){
    const nextClip=next && lane.clips.byId(next.clipUid.value);
    if(next===segment && nextClip===clip)return;
    if(!keepDrag)cancelGesture();
    editName=null;name.readOnly=true;
    if(segment)closePicker();report();dispose(clipOff);
    const changedClip=clip!==nextClip;
    segment=next;clip=nextClip;aligned=undefined;midi=undefined;notesReady=false;
    if(changedClip){transpose=0;velocityScale=100;}
    if(!clip || clip.clipType.value==='midi')watchSource(undefined);
    if(!clip)return;
    const ctx=session.context;
    clipOff.push(session.musical.timeline.onChange(schedule));
    for(const prop of [ctx.grid,ctx.property('grid_modifier'),ctx.property('grid_adaptive'),ctx.gridEnable,ctx.pixelsPerTick])
      clipOff.push(prop.onChange(schedule));
    for(const list of [session.musical.tempoMap,session.musical.timeSignatures])
      SelectionInspector.watch(list,clipOff,schedule,{recursive:true});
    for(const p of [clip.name,clip.muted,clip.property('color')])clipOff.push(p.onChange(schedule));
    if(clip.clipType.value==='midi'){
      const a=clip,s=session;
      SelectionInspector.watch(a,clipOff,schedule);
      const table=midi=new Luna.MidiClip(client,a.path,a.midiSourceStart,{
        sessionPath:s.path,sessionUid:s.id,playlistUid:lane.id,clipUid:a.id,
        startTick:()=>a.start.value,transactionMode:()=>s.transactionMode});
      const watch=client.store.watch(table.path,{load:false});
      clipOff.push(()=>table.dispose(),watch.release,table.notes.onChange(schedule));
      table.ready().then(()=>{if(midi===table){notesReady=true;schedule();}},error=>{if(midi===table)report(error);});
      return;
    }
    for(const p of [clip.gain,clip.sourceUid,...['pitch','alg_type','tempo_candidate'].map(k=>clip.property(k))])
      clipOff.push(p.onChange(schedule));
    clipOff.push(clip.warps.onAnyChange(schedule,{props:['start','sourceStart','type']}));
    SelectionInspector.watch(clip.warps,clipOff,schedule,{recursive:true});
  }
  function follow(s,t,l,c){
    const isInstrument=t?.trackType.value==='instrument';
    if(!hasClipRange(s,t,l) && !selectionEdit?.matches() && !gesture?.fadeSelection?.matches())l=undefined;
    if(l!==lane || s!==session){
      watchSegment(undefined);dispose(laneOff);lane=l;session=s;client=c;
      if(l){
        if(isInstrument)SelectionInspector.watch(l.clips,laneOff,schedule);
        laneOff.push(l.compiledClips.onAnyChange(schedule,{props:['start','stop','clipUid','fadeIn','fadeOut','reportsFades']}),
          l.clips.onAnyChange(schedule,{props:['clipType','start','stop']}));
        SelectionInspector.watch(l.compiledClips,laneOff,schedule,{recursive:true});
      }
    }
    track=t;
    if(selectionEdit){
      if(selectionEdit.matches())return;
      selectionEdit=null;
    }
    if(gesture?.fadeSelection?.matches())return;
    watchSegment(selected());root.hidden=!clip;if(!clip)return;
    const kind=midi?'MIDI clip':'Audio clip';
    root.classList.toggle('midi',!!midi);
    root.setAttribute('aria-label',kind+' inspector');el('clip-kind').textContent=kind;
    name.setAttribute('aria-label',kind+' name');el('clip-mute').setAttribute('aria-label','Mute '+kind);
    for(const section of root.querySelectorAll('[data-clip-kind]'))section.hidden=section.dataset.clipKind!==(midi?'midi':'audio');
    if(!midi)watchSource(clip.sourceUid.value);
    const color=clip.property('color').value;
    root.style.setProperty('--track-color',Number.isInteger(color)?'#'+(color&0xffffff).toString(16).padStart(6,'0'):el('folder').style.getPropertyValue('--track-color'));
    if(!editName)name.value=clip.name.value ?? '';name.disabled=!!busy;
    el('clip-mute').setAttribute('aria-pressed',String(!!clip.muted.value));el('clip-mute').disabled=!!busy;
    for(const paint of quantities)paint();
    const secs=duration();length.textContent=Number.isFinite(secs)?secs.toFixed(3)+' s':'—';
    const grid=effectiveGrid();
    const snapDivision=divisions.find(([value])=>value===(grid.display ?? grid.grid))?.[1];
    const snapLabel=quant.follow && snapDivision?'Snap · '+snapDivision:'Follow snap';
    gridPicker(quant.follow?'snap':quant.grid,[...divisions,['snap',snapLabel]],!!busy);
    modifierPicker(grid.modifier,modifiers,!!busy || quant.follow);
    el('clip-quantize').disabled=!!busy;
    el('clip-quantize').textContent=midi?'Quantize notes':'Quantize transients';
    if(midi){renderNotes();return;}
    for(const paint of shapeViews)paint();
    const algorithm = clip.property('alg_type').value;
    warpPicker(algorithm, SelectionInspector.warpChoices, !!busy || !SelectionInspector.canEditClipWarp(track,clip),
      algorithm === 'undefined' ? 'Default' : algorithm === 'ara' ? 'ARA' : algorithm || 'Unavailable');
    const opts=candidates().map((item,i)=>[String(i),item.bpm.toFixed(2)+' BPM']);
    candidatePicker(String(index()),opts,!!busy || !opts.length);
    const bpm=timeline().tempoLoaded?timeline().tempoAt(0):undefined;
    el('clip-bpm').textContent=bpm?Number(bpm.toFixed(2))+' BPM':'—';
    const candidate=selectedTempo();
    el('clip-set-tempo').disabled=!!busy || !candidate || !bpm || Math.abs(candidate-bpm)<.0001;
    el('clip-align').disabled=!!busy || !whole() || !candidate || aligned===alignKey();
    el('clip-reset').disabled=!!busy || !clip.warps.items.length;
    el('clip-file').textContent=el('clip-file').title=source?.displayName.value || source?.name.value || '—';
    el('clip-format').textContent=[source?.stemFormat.value,source?.sampleRate.value && source.sampleRate.value/1000+' kHz'].filter(Boolean).join(' · ') || '—';
    el('clip-instrument').textContent=analysis?.instrument || '—';
  }
  return {follow};
}
