(() => {
  const el = id => document.getElementById(id);
  const panel = el('folder'), status = el('status'), name = el('name');
  const members = el('members');
  let client, session, bound, current, editing, pending;
  let generation = 0, queued = false;
  let routeLoad, routeState = 'idle', instrumentSlot, deviceNames = [], inputRevision = 0;
  const subscriptions = [], channels = [];
  const pluginNames=new Map();

  function message(text) {
    status.textContent = text;
    status.hidden = !text;
  }
  function clear(list) {
    while (list.length) list.pop()();
  }
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; render(); });
  }
  let activeLane, laneState, groupState;
  const laneSubscriptions = [], clipSubscriptions = [];

  function watchLane(lane) {
    if (activeLane === lane) return;
    clear(laneSubscriptions);
    clear(clipSubscriptions);
    activeLane = lane;
    laneState = 'loading';
    if (!lane) return;
    function watchAlgorithms() {
      clear(clipSubscriptions);
      for (const clip of lane.clips.items) {
        SelectionInspector.watch(clip,clipSubscriptions,schedule);
        clipSubscriptions.push(clip.property('alg_type').onChange(schedule));
      }
      schedule();
    }
    laneSubscriptions.push(lane.clips.onChange(watchAlgorithms));
    const laneWatch=lane.clips.watch();laneSubscriptions.push(laneWatch.release);
    laneWatch.ready.then(() => {
      if (activeLane !== lane) return;
      laneState = 'ready'; watchAlgorithms();
    }).catch(() => {
      if (activeLane === lane) { laneState = 'error'; schedule(); }
    });
  }

  function renderVersion(track,paint) {
    const versions = SelectionInspector.trackVersions(session,track).map(lane =>
      [lane.id, lane.name.value || 'V' + lane.version.value]);
    paint(track.playlistUid.value,versions,name.disabled || track.frozen.value || versions.length<2);
  }
  function renderInstrument(track) {
    const id=instrumentSlot?.pluginId.value,slotName=instrumentSlot?.pluginName.value;
    if(id && !slotName && !pluginNames.has(id)){
      pluginNames.set(id,id);
      client.raw.get('/plugins/'+encodeURIComponent(id),{children:false,commands:false,flatvalue:true,propfilter:['name']})
        .then(result=>{pluginNames.set(id,result.properties?.name || id);schedule();},()=>{});
    }
    el('instrument-name').textContent=el('instrument-name').title=slotName || pluginNames.get(id) || 'None';
    const input=track.property('midi_input_source').value;
    const inputs=deviceNames.map(device=>[device,device==='All'?'All devices':device]);
    if(!deviceNames.includes(input))inputs.unshift([input ?? '',input || 'Default']);
    inputPicker(input ?? '',inputs,name.disabled || !deviceNames.length);
    channelPicker(String(track.property('midi_input_channel').value),channelChoices,name.disabled || track.property('midi_input_channel').value==null);
    renderVersion(track,instrumentVersionPicker);
  }
  function renderAudio(track) {
    const follows = track.property('follows').value;
    tempoPicker(follows, tempoChoices, name.disabled || !['ticks','time'].includes(follows));
    renderVersion(track,versionPicker);
    const groups = session.groups.sorted.filter(group =>
      group.attributes.value?.includes('edit') && group.members.value?.includes(track.id));
    el('groups').textContent = el('groups').title = groupState === 'ready'
      ? groups.map(group => group.name.value).join(', ') || 'None' : groupState === 'error' ? 'Unavailable' : 'Loading…';
    const lane = session.playlistFor(track);
    watchLane(lane);
    const code = track.property('alg_type').value;
    warpPicker(SelectionInspector.trackWarpKey(code), SelectionInspector.warpChoices,
      name.disabled || laneState !== 'ready' || !SelectionInspector.canEditWarp(track,lane),
      code === -1 ? 'Default' : 'Unavailable');
  }

  function render() {
    if (!session) return;
    const selected = SelectionInspector.selected(session);
    if (selected !== current) {
      editing = null;
      name.readOnly = true;
      closePicker();
      current = selected;
      watchChannels();
      if (routeState === 'error') routeState = 'idle';
      message('');
    }
    panel.hidden = !current;
    if (!current) {clipPanel.follow(null);watchLane(null);message('Select an audio, instrument, bus, or folder track.');return;}
    const isAudio = current.trackType?.value === 'audio';
    const isInstrument = current.trackType?.value === 'instrument';
    const isFolder = current.isFolder;
    const kind = SelectionInspector.kind(current);
    panel.className = kind.toLowerCase() + '-view';
    el('audio-settings').hidden = !isAudio;
    el('instrument-settings').hidden = !isInstrument;
    el('bus-settings').hidden = panel.querySelector('details').hidden = isAudio || isInstrument;
    el('kind').textContent = kind + ' track';
    el('format').textContent = isFolder ? '' : current.stemFormat.value;
    name.setAttribute('aria-label', kind + ' track name');
    const color = current.color.value;
    panel.style.setProperty('--track-color', Number.isInteger(color)
      ? '#' + (color & 0xffffff).toString(16).padStart(6,'0') : '#a1adb3');
    if (!editing) name.value = current.name.value ?? '';
    name.disabled = pending === current;
    if (isAudio) { renderAudio(current); clipPanel.follow(session, current, activeLane, client); return; }
    watchLane(null);
    if (isInstrument) {renderInstrument(current);clipPanel.follow(session,current,session.playlistFor(current),client);return;}
    clipPanel.follow(null);
    if (!isFolder && routeState === 'idle') loadRoutes();
    const data = SelectionInspector.snapshot(session, current);
    el('bus-type').textContent = data.type;
    el('output').textContent = el('output').title = routeState === 'ready' ? data.output : routeMessage();
    panel.querySelector('summary').textContent = isFolder ? 'Folder members' : 'Feeding this bus';
    modePicker(data.mode, modeChoices, name.disabled || current.busType.value !== 'aux');
    el('parent').textContent = data.parent;
    el('routing').textContent = data.mode === 'summing' ? 'Through ' + data.name : 'Pass through';
    const rows = data.members.map(member => {
      const row = document.createElement('li'), icon = document.createElement('span');
      const title = document.createElement('span'), format = document.createElement('span');
      icon.className = 'member-icon ' + member.kind.toLowerCase();
      icon.setAttribute('aria-hidden','true');
      title.className = 'member-name';
      title.textContent = title.title = member.name;
      format.className = 'format';
      format.textContent = member.kind === 'Folder' ? 'Folder' : member.format;
      row.append(icon,title,format);
      return row;
    });
    if (!rows.length) {
      const empty = document.createElement('li');
      empty.textContent = isFolder ? 'No member tracks' :
        routeState === 'ready' ? 'No channels feed this bus' : routeMessage();
      rows.push(empty);
    }
    members.replaceChildren(...rows);
  }
  async function edit(target, property, value) {
    if (!target || pending === target || !session || SelectionInspector.selected(session) !== target) return;
    message('');
    pending = target;
    render();
    try { await SelectionInspector.edit(session,target,property,value); }
    catch (error) { if (current === target) message(error.message); }
    finally { if (pending === target) pending = null; schedule(); }
  }
  name.ondblclick = () => {
    if (!current || name.disabled) return;
    editing = current;
    name.readOnly = false;
    name.focus();name.select();
  };
  name.onkeydown = event => {
    if (!editing || !['Enter','Escape'].includes(event.key)) return;
    event.preventDefault();
    if (event.key === 'Escape') editing = null;
    name.blur();
  };
  name.onblur = () => {
    const target = editing, value = name.value;
    editing = null;
    name.readOnly = true;
    if (target) void edit(target,'name',value);
    else schedule();
  };
  let openPicker;
  function closePicker() {
    if (!openPicker) return;
    openPicker.list.hidden = true;
    openPicker.trigger.setAttribute('aria-expanded','false');
    openPicker = null;
  }

  function bindPicker(property, getTarget = () => current, commit = edit) {
    const trigger = el(property), list = el(property + '-list'), root = trigger.parentElement;
    let choices = [];
    const caption = document.createElement('span');
    trigger.replaceChildren(caption);
    trigger.onclick = () => {
      const wasOpen = !list.hidden;
      closePicker();
      if (wasOpen) { trigger.focus(); return; }
      if (trigger.disabled) return;
      const target = getTarget();
      list.replaceChildren(...choices.map(([value,label]) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = button.title = label;
        button.value = value;
        button.setAttribute('aria-pressed', String(value === trigger.value));
        button.onclick = () => {
          closePicker();
          trigger.focus();
          void commit(target,property,value);
        };
        return button;
      }));
      list.hidden = false;
      openPicker = {trigger,list,root};
      trigger.setAttribute('aria-expanded','true');
      (list.querySelector('[aria-pressed=true]') || list.firstElementChild)?.focus();
    };
    // Keep focus inside an open picker until its option or trigger receives the click.
    root.onmousedown = event => {
      if (!list.hidden && event.button === 0) event.preventDefault();
    };
    root.onfocusout = event => {
      if (!list.hidden && !root.contains(event.relatedTarget)) closePicker();
    };
    list.onkeydown = event => {
      if (event.key === 'Escape') { closePicker(); trigger.focus(); }
      else if (event.key === 'ArrowDown') event.target.nextElementSibling?.focus();
      else if (event.key === 'ArrowUp') event.target.previousElementSibling?.focus();
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    return (value, nextChoices, disabled, fallback = '—') => {
      if (!list.hidden && (disabled || trigger.value !== value ||
          choices.length !== nextChoices.length || choices.some(([v,l],i) =>
            v !== nextChoices[i][0] || l !== nextChoices[i][1]))) closePicker();
      choices = nextChoices;
      trigger.value = value ?? '';
      caption.textContent = choices.find(([key]) => key === value)?.[1] ?? fallback;
      trigger.title = caption.textContent;
      trigger.disabled = disabled;
    };
  }
  const warpPicker = bindPicker('warp');
  const tempoChoices = [['ticks','Follow tempo'],['time','Unsynced']];
  const modeChoices = [['none','Off'],['container','Container'],['summing','Summing']];
  const tempoPicker = bindPicker('tempo'), versionPicker = bindPicker('version'), modePicker = bindPicker('mode');
  const channelChoices=Array.from({length:17},(_,i)=>[String(i),i?'Channel '+i:'All channels']);
  const channelPicker=bindPicker('midi-channel');
  const inputPicker=bindPicker('midi-input',()=>current,(target,field,value)=>{
    if(deviceNames.includes(value))return edit(target,field,value);
  });
  const instrumentVersionPicker=bindPicker('instrument-version',()=>current,(target,_,value)=>edit(target,'version',value));
  const clipPanel = createClipPanel({bindPicker,closePicker,schedule});
  document.addEventListener('pointerdown',event => {
    if (openPicker && !openPicker.root.contains(event.target)) closePicker();
  });

  function routeMessage() {
    return routeState === 'error' ? 'Routing unavailable' : 'Loading routing…';
  }
  function loadRoutes() {
    const token = {};
    routeLoad = token;
    routeState = 'loading';
    Promise.all(session.channelsInOrder.map(channel => channel.outputs.load())).then(
      () => { if (routeLoad === token) { routeState = 'ready'; schedule(); } },
      () => { if (routeLoad === token) { routeState = 'error'; schedule(); } }
    );
  }
  function watchChannels() {
    routeLoad = null;
    routeState = 'idle';
    clear(channels);
    instrumentSlot=null;deviceNames=[];++inputRevision;
    if(!session || !current){schedule();return;}
    const selected=current;
    if(current.trackType){
      const playlists=session.playlists,rows=[];
      const watchVersions=()=>{
        clear(rows);
        for(const lane of playlists.items)SelectionInspector.watch(lane,rows,schedule);
        schedule();
      };
      channels.push(()=>clear(rows),playlists.onChange(watchVersions),
        playlists.onAnyChange(schedule,{props:['name','version','trackUid']}));
      SelectionInspector.watch(playlists,channels,schedule);
      watchVersions();
    }
    if(current.trackType?.value==='audio'){
      const groups=session.groups,watch=groups.watch({recursive:true});
      groupState='loading';
      let watching=true;
      channels.push(()=>{watching=false;watch.release();},groups.onAnyChange(schedule,{props:['name','members','attributes','order']}));
      watch.ready.then(()=>{if(watching){groupState='ready';schedule();}},
        ()=>{if(watching){groupState='error';schedule();}});
    }
    if(current.trackType?.value==='instrument'){
      instrumentSlot=current.effects.member('instrument');
      SelectionInspector.watch(instrumentSlot,channels,schedule);
      channels.push(instrumentSlot.pluginName.onChange(schedule),instrumentSlot.pluginId.onChange(schedule));
      const refreshInputs=async()=>{
        const revision=++inputRevision;
        try {
          const info=await client.raw.get(selected.path,{children:false,commands:false,propfilter:['midi_input_source']});
          if(revision!==inputRevision || selected!==current)return;
          const choices=info.properties?.midi_input_source?.values;
          deviceNames=(choices ?? []).map(item=>item.value).filter(v=>typeof v==='string');
          schedule();
        } catch {if(revision===inputRevision){deviceNames=[];schedule();}}
      };
      const devices=client.store.watch(client.midiDevices.path,{load:{levels:1,properties:false,commands:false}});
      channels.push(devices.release,client.midiDevices.onChange(refreshInputs));
      devices.ready.then(refreshInputs,refreshInputs);
    }
    const isBus=!!current.busType;
    for(const ch of isBus ? session.channelsInOrder : [current]){
      SelectionInspector.watch(ch,channels,schedule);
      if(isBus && !current.isFolder){
        SelectionInspector.watch(ch.outputs,channels,schedule,{recursive:true});
        channels.push(ch.outputs.onAnyChange(schedule,{props:['assignments']}));
      }
      const props=[ch.busType,ch.name,ch.folderUid,ch.order,ch.color,ch.folderMode,ch.stemFormat,ch.trackType,ch.playlistUid,ch.frozen];
      if(ch.trackType?.value==='instrument')props.push(ch.property('midi_input_source'),ch.property('midi_input_channel'));
      if(ch.trackType?.value==='audio')props.push(ch.property('follows'),ch.property('alg_type'));
      for(const prop of props)if(prop)channels.push(prop.onChange(schedule));
    }
    if(isBus)channels.push(current.folderMode.onChange(watchChannels));
    schedule();
  }
  function detach() {
    generation++;++inputRevision;
    clipPanel.follow(null);
    watchLane(null);
    closePicker();
    routeLoad = null;
    routeState = 'idle';
    clear(subscriptions);clear(channels);
    session = bound = current = editing = pending = null;
    name.readOnly = true;panel.hidden = true;
  }
  async function connect() {
    message('Connecting to LUNA…');
    let luna;
    try { luna = await Luna.connect(); }
    catch {setTimeout(connect,1500);return;}
    client = luna;
    // The SDK's browser transport shortcuts call session.ready(). Read transport on demand.
    const shortcuts=Luna.bindShortcuts(luna,{bindings:{togglePlayback:[],toggleRecord:[]}});
    const transportKeys=new Luna.Shortcuts(luna);
    let transportAction=Promise.resolve(),heldKey;
    function transportDown(event){
      if(event.defaultPrevented || event.isComposing || event.target.closest?.('input:not([readonly]),textarea,[contenteditable=true]'))return;
      const command=transportKeys.commandFor(event),target=session;
      if(!target || !['togglePlayback','toggleRecord'].includes(command))return;
      event.preventDefault();heldKey=event.code;
      if(!event.repeat)transportAction=transportAction.then(async()=>{
        if(target!==session)return;
        await target.reload({flatvalue:true,children:false,commands:false,propfilter:['playing','record_enabled']});
        if(target===session)await target.transport[command==='toggleRecord'?'toggleRecord':'toggle']();
      }).catch(error=>message(error.message));
    }
    function transportUp(event){if(event.code===heldKey){event.preventDefault();heldKey=undefined;}}
    if(shortcuts.installed){
      window.addEventListener('keydown',transportDown);window.addEventListener('keyup',transportUp);
    }
    window.addEventListener('pagehide',()=>{
      detach();shortcuts.dispose();window.removeEventListener('keydown',transportDown);
      window.removeEventListener('keyup',transportUp);void luna.close();
    },{once:true});
    async function follow() {
      const next = luna.sessions.current();
      if (next && bound === next) return;
      detach();
      if (!next) {message('Open a LUNA session.');return;}
      bound = next;
      const token = generation;
      message('Loading tracks…');
      try {
        const watches=[next.context,next.tracks,next.buses].map(node=>node.watch());
        for(const watch of watches)subscriptions.push(watch.release);
        await Promise.all(watches.map(watch=>watch.ready));
        if (generation !== token) return;
        session = next;
        for (const prop of [next.context.focus,next.context.selectionTracks,next.context.lastSelectedTrack,next.context.selectionStart,next.context.selectionStop,next.context.selectionPlaylists]) subscriptions.push(prop.onChange(schedule));
        subscriptions.push(next.tracks.onAnyChange(schedule,{props:['trackType']}));
        for (const list of [next.tracks,next.buses]) subscriptions.push(list.onChange(watchChannels));
        message('');watchChannels();render();
      } catch (error) { if (generation === token) {detach();message(error.message);} }
    }
    luna.status.onChange(() => {
      if (luna.status.value === 'disconnected') {detach();message('Reconnecting to LUNA…');}
      if (luna.status.value === 'connected') void follow();
    });
    await luna.sessions.ready();
    luna.sessions.focused.onChange(follow);
    luna.sessions.items.onChange(follow);
    await follow();
  }
  connect().catch(error=>message(error.message));
})();
