if(fixture.live){
  const sdk=Luna;
  globalThis.Luna={...sdk,connect:(options={})=>sdk.connect({...options,host:'127.0.0.1'})};
}else{
  // Each client has its own port so the panel's watches can be checked independently of the test driver.
  const sdk=Luna,engine=new sdk.MockEngine();
  engine.addSession('qa',{name:'Panel QA'});
  globalThis.panelMockEngine=engine;
  const clients=[];
  globalThis.inspectorTestWatches=clients;
  globalThis.Luna={...sdk,connect:async(options={})=>{
    const port=engine.port(),records=[];
    clients.push(records);
    const subscribe=port.subscribe.bind(port);
    port.subscribe=(path,listener,options)=>{
      const record={path,recursive:!!options?.recursive,active:true};
      records.push(record);
      const off=subscribe(path,listener,options);
      return ()=>{record.active=false;off();};
    };
    const client=await sdk.connect({...options,port_:port});
    const get=client.raw.get.bind(client.raw);
    client.raw.get=async(path,options)=>{
      const result=await get(path,options);
      if(options?.propfilter?.includes('midi_input_source') && result.properties?.midi_input_source){
        result.properties.midi_input_source.values=['All','None','Stage Keys'].map(value=>({value}));
      }
      return result;
    };
    return client;
  }};
}
