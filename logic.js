// Use the edit selection. Tool focus can fall back to an unrelated channel.
const SelectionInspector = {
  watch(node, releases, changed, options) {
    const watch=node.watch(options);
    releases.push(watch.release);
    watch.ready.then(changed,()=>{});
  },

  selected(session) {
    const ids = session?.context.selectionTracks.value ?? [];
    const last = session?.context.lastSelectedTrack.value;
    const id = ids.includes(last) ? last : ids[0];
    const track = session?.tracks.byId(id);
    return ['audio','instrument'].includes(track?.trackType.value) ? track : session?.buses.byId(id) ?? null;
  },

  kind(channel) {
    if (channel.isFolder) return 'Folder';
    if (channel.busType) return 'Bus';
    return channel.trackType.value === 'instrument' ? 'Instrument' : 'Audio';
  },

  feeds(session, bus) {
    const feeds = [];
    for (const channel of session.channelsInOrder) {
      if (channel === bus) continue;
      for (const output of channel.outputs.items) {
        const send = /^send_(\d+)$/.exec(output.id);
        if (!send && output.id !== 'main' && !/^cue_\d+$/.test(output.id)) continue;
        if (!output.assignments.value?.some(route => route.value === bus.id)) continue;
        let label = 'Main output';
        if (send) label = 'Send ' + (Number(send[1]) + 1);
        else if (output.id.startsWith('cue_')) label = 'Cue ' + (Number(output.id.slice(4)) + 1);
        feeds.push({name: channel.name.value, kind: this.kind(channel), format: label});
      }
    }
    return feeds;
  },

  snapGrid({enabled,grid,modifier,adaptive,quarterPixels,denominator}) {
    if(enabled===false)return {grid:'unknown',modifier:'normal'};
    // LUNA switches adaptive divisions at 28 logical pixels per straight grid interval.
    if(adaptive && quarterPixels>0){
      const division=[64,32,16,8,4,2].find(n=>quarterPixels*4/n>=28);
      if(!division)return {grid:'bar',modifier:'normal'};
      grid=division===denominator?'beat':'1_'+division;
    }
    return {grid:grid ?? '1_4',display:grid==='beat'?'1_'+denominator:grid,
      modifier:['bar','beat','unknown'].includes(grid)?'normal':modifier ?? 'normal'};
  },

  trackVersions(session, track) {
    return session.playlists.items.filter(lane => lane.trackUid.value === track.id)
      .sort((a,b) => a.version.value - b.version.value);
  },

  audioWarp(lane, trackAlgorithm) {
    if (!lane) return 'Unavailable';
    const clips = lane.clips.items.filter(clip => clip.property('clip_type').value === 'audio');
    if (!clips.length) return 'No audio';
    const inherited = {1:'monophonic',6:'ua_stretch'}[trackAlgorithm];
    const algorithms = new Set(clips.map(clip => {
      const value = clip.property('alg_type').value;
      return !value || value === 'undefined' ? inherited : value;
    }));
    if (algorithms.size > 1) return 'Mixed';
    const [algorithm] = algorithms;
    const names = {ua_stretch:'LUNA Polyphonic', razor_blade:'LUNA Razor Blade',
      polyphonic:'Polyphonic', monophonic:'Monophonic', varispeed:'Varispeed', ara:'ARA'};
    return names[algorithm] || algorithm || 'Unavailable';
  },

  snapshot(session, bus) {
    const parent = bus.folderUid.value;
    const type = bus.busType.value ?? '';
    const rows = bus.main.assignments.value ?? [];
    return {
      name: bus.name.value ?? '',
      parent: parent ? session.buses.byId(parent)?.name.value ?? 'Unknown folder' : 'Session root',
      mode: bus.folderMode.value ?? 'none',
      type: type.startsWith('cue_') ? 'Cue ' + (Number(type.slice(4)) + 1) : type,
      format: bus.stemFormat.value,
      output: rows.map(row => session.buses.byId(row.value)?.name.value || row.name || 'Missing output').join(', ') || 'Unassigned',
      members: bus.isFolder ? session.folderContents(bus).map(channel => ({
        name: channel.name.value ?? '',
        kind: this.kind(channel),
        format: channel.isFolder ? 'Folder' : channel.stemFormat.value ?? ''
      })) : this.feeds(session, bus)
    };
  },

  async edit(session, bus, change, value) {
    if (!bus || this.selected(session) !== bus) return;
    if (change === 'name') {
      const name = value.trim();
      if (name && name !== bus.name.value) {
        if(bus.trackType?.value==='instrument')await bus.rename(name);
        else await bus.name.set(name);
      }
    } else if (['audio','instrument'].includes(bus.trackType?.value)) {
      if (bus.trackType.value==='instrument') {
        if (change==='midi-channel' && /^(?:[0-9]|1[0-6])$/.test(value))
          return bus.property('midi_input_channel').set(Number(value));
        if (change==='midi-input' && typeof value==='string' && value)
          return bus.property('midi_input_source').set(value);
      }
      if (bus.trackType.value==='audio' && change === 'tempo' && ['ticks','time'].includes(value)) {
        const follows = bus.property('follows');
        if (follows.value !== value) await follows.set(value);
      } else if (change === 'version' && !bus.frozen.value && bus.playlistUid.value !== value) {
        const lane = this.trackVersions(session,bus).find(item => item.id === value);
        if (!lane) return;
        await session.setPlaylist(bus.id, lane.version.value);
        await Luna.settle(() => bus.playlistUid.value === lane.id, 'Switch track version', {refresh:() => bus.reload()});
      }
    } else if (change === 'mode' && bus.busType.value === 'aux' &&
        ['none','container','summing'].includes(value) && value !== bus.folderMode.value) {
      await bus.setFolderMode(value);
    }
  }
};
globalThis.SelectionInspector = SelectionInspector;
