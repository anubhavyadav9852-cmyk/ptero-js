/* Nebula theme - client JS: optional wallpaper + Login/Register switch. Safe: does nothing if anything is missing. */
(function(){
  try{
    var base=(document.currentScript&&document.currentScript.src||'').replace(/client\.js.*$/,'');
    /* wallpaper: if assets/bg.jpg exists it is used on every page */
    var img=new Image();
    img.onload=function(){document.documentElement.style.setProperty('--nb-bg-img','url("'+img.src+'")');document.body.classList.add('nb-bg-img')};
    img.src=base+'assets/bg.jpg';
  }catch(e){}
  function toast(t){var d=document.createElement('div');d.className='nb-toast';d.textContent=t;document.body.appendChild(d);setTimeout(function(){d.remove()},4000)}
  function addSwitch(){
    try{
      if(!/\/auth\/login/.test(location.pathname))return;
      var h=document.querySelector('[class*="LoginFormContainer___StyledH"]');
      if(!h||document.querySelector('.nb-switch'))return;
      var s=document.createElement('div');s.className='nb-switch';
      s.innerHTML='<a class="on">Login</a><a>Register</a>';
      s.lastChild.addEventListener('click',function(){
        location.href=window.NebulaRegisterUrl||'/auth/register';
      });
      h.parentNode.insertBefore(s,h);
    }catch(e){}
  }
  new MutationObserver(addSwitch).observe(document.documentElement,{childList:true,subtree:true});
  addSwitch();
})();

/* ---------- Plugin installer (needs the panel's /plugins API) ---------- */
(function(){
  var API=null;
  function serverId(){var m=location.pathname.match(/^\/server\/([^\/]+)/);return m?m[1]:null}
  function cookie(n){var m=document.cookie.match(new RegExp('(?:^|; )'+n+'=([^;]*)'));return m?decodeURIComponent(m[1]):''}
  function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
  function api(path,opt){
    opt=opt||{};opt.credentials='same-origin';
    opt.headers=Object.assign({'Accept':'application/json','X-Requested-With':'XMLHttpRequest','X-XSRF-TOKEN':cookie('XSRF-TOKEN')},opt.headers||{});
    if(opt.body&&typeof opt.body!=='string'){opt.body=JSON.stringify(opt.body);opt.headers['Content-Type']='application/json'}
    return fetch('/api/client/servers/'+serverId()+path,opt).then(function(r){
      return r.json().catch(function(){return{}}).then(function(j){
        if(!r.ok){var m=(j.errors&&j.errors[0]&&j.errors[0].detail)||'Request failed ('+r.status+')';throw new Error(m)}
        return j})})
  }
  var state={loader:'paper',version:'',q:'',offset:0,installed:{}};
  var root;
  function build(){
    if(root)return;
    root=document.createElement('div');root.className='nbp-back';root.hidden=true;
    root.innerHTML='<div class="nbp-modal" role="dialog" aria-label="Plugins">'+
      '<div class="nbp-head"><h2>Plugins</h2><button class="nbp-x" aria-label="Close">&times;</button></div>'+
      '<div class="nbp-tabs"><button data-t="browse" class="on">Browse</button><button data-t="inst">Installed</button></div>'+
      '<div class="nbp-bar"><input class="nbp-q" placeholder="Search plugins (e.g. EssentialsX)">'+
      '<select class="nbp-l"><option>paper</option><option>spigot</option><option>purpur</option><option>folia</option><option>fabric</option><option>forge</option><option>neoforge</option></select>'+
      '<input class="nbp-v" placeholder="MC version (optional) 1.21.4"></div>'+
      '<div class="nbp-body"></div><div class="nbp-foot"></div></div>';
    document.body.appendChild(root);
    root.addEventListener('click',function(e){if(e.target===root||e.target.className==='nbp-x')close()});
    root.querySelector('.nbp-q').addEventListener('keydown',function(e){if(e.key==='Enter'){state.q=this.value.trim();state.offset=0;search()}});
    root.querySelector('.nbp-l').addEventListener('change',function(){state.loader=this.value;state.offset=0;search()});
    root.querySelector('.nbp-v').addEventListener('change',function(){state.version=this.value.trim();state.offset=0;search()});
    root.querySelectorAll('.nbp-tabs button').forEach(function(b){b.addEventListener('click',function(){
      root.querySelectorAll('.nbp-tabs button').forEach(function(x){x.classList.toggle('on',x===b)});
      root.querySelector('.nbp-bar').style.display=b.dataset.t==='browse'?'flex':'none';
      b.dataset.t==='browse'?search():installed()})});
    document.addEventListener('keydown',function(e){if(e.key==='Escape'&&!root.hidden)close()});
  }
  function body(){return root.querySelector('.nbp-body')}
  function foot(t,bad){var f=root.querySelector('.nbp-foot');f.textContent=t||'';f.className='nbp-foot'+(bad?' bad':'')}
  function open(){build();root.hidden=false;document.body.style.overflow='hidden';search();loadInstalled()}
  function close(){root.hidden=true;document.body.style.overflow=''}
  function loadInstalled(){return api('/plugins?dir='+(/fabric|forge/.test(state.loader)?'mods':'plugins')).then(function(j){state.installed={};(j.data||[]).forEach(function(f){state.installed[f.name.toLowerCase()]=1})}).catch(function(){})}
  function card(h){
    var ic=h.icon_url?'<img src="'+esc(h.icon_url)+'" alt="" loading="lazy">':'<span class="nbp-ph">'+esc(h.title.charAt(0).toUpperCase())+'</span>';
    return '<div class="nbp-card"><div class="nbp-ic">'+ic+'</div><div class="nbp-tx"><b>'+esc(h.title)+'</b><small>by '+esc(h.author)+' · '+Number(h.downloads).toLocaleString()+' downloads</small><p>'+esc(h.description)+'</p></div><button class="nbp-go" data-id="'+esc(h.id)+'">Install</button></div>'}
  function bindInstall(scope){scope.querySelectorAll('.nbp-go:not([data-b])').forEach(function(b){b.dataset.b='1';b.addEventListener('click',function(){install(b)})})}
  function search(append){
    if(!append){state.offset=0;body().innerHTML='<div class="nbp-msg">Loading…</div>';foot('')}
    var qs='?q='+encodeURIComponent(state.q)+'&loader='+state.loader+'&version='+encodeURIComponent(state.version)+'&offset='+state.offset;
    api('/plugins/search'+qs).then(function(j){
      var old=body().querySelector('.nbp-more');if(old)old.remove();
      if(!append){body().innerHTML=''}
      if(!j.hits.length&&!append){body().innerHTML='<div class="nbp-msg">No plugins found.</div>';return}
      body().insertAdjacentHTML('beforeend',j.hits.map(card).join(''));
      bindInstall(body());
      state.offset+=j.hits.length;
      if(state.offset<j.total&&j.hits.length){
        var m=document.createElement('button');m.className='nbp-more';m.textContent='Load more ('+state.offset+' of '+Number(j.total).toLocaleString()+')';
        m.addEventListener('click',function(){m.disabled=true;m.textContent='Loading…';search(true)});body().appendChild(m);
      }else{foot('Showing all '+Number(j.total).toLocaleString()+' plugins.')}
    }).catch(function(e){var o=body().querySelector('.nbp-more');if(o){o.disabled=false;o.textContent='Retry'}else body().innerHTML='<div class="nbp-msg bad">'+esc(e.message)+'</div>'});
  }
  function install(b){
    b.disabled=true;b.textContent='Installing…';
    api('/plugins/install',{method:'POST',body:{project_id:b.dataset.id,loader:state.loader,version:state.version}}).then(function(j){
      b.textContent='Installed ✓';foot('Installed '+j.installed+'. Restart the server to load it.');state.installed[j.installed.toLowerCase()]=1;
    }).catch(function(e){b.disabled=false;b.textContent='Install';foot(e.message,true)})
  }
  function installed(){
    body().innerHTML='<div class="nbp-msg">Loading…</div>';foot('');
    api('/plugins?dir='+(/fabric|forge/.test(state.loader)?'mods':'plugins')).then(function(j){
      if(!j.data.length){body().innerHTML='<div class="nbp-msg">No plugins installed yet.</div>';return}
      body().innerHTML=j.data.map(function(f){return '<div class="nbp-card"><div class="nbp-ic"><span class="nbp-ph">J</span></div><div class="nbp-tx"><b>'+esc(f.name)+'</b><small>'+(f.size/1024).toFixed(0)+' KB</small></div><button class="nbp-del" data-n="'+esc(f.name)+'" data-d="'+esc(j.directory)+'">Delete</button></div>'}).join('');
      body().querySelectorAll('.nbp-del').forEach(function(b){b.addEventListener('click',function(){
        if(b.dataset.arm!=='1'){b.dataset.arm='1';b.textContent='Sure?';setTimeout(function(){b.dataset.arm='';b.textContent='Delete'},3000);return}
        api('/files/delete',{method:'POST',body:{root:b.dataset.d,files:[b.dataset.n]}}).then(function(){installed();foot('Deleted '+b.dataset.n+'. Restart the server to apply.')}).catch(function(e){foot(e.message,true)})})});
    }).catch(function(e){body().innerHTML='<div class="nbp-msg bad">'+esc(e.message)+'</div>'});
  }
  function navAnchor(){return document.querySelector('a[href$="/files"]')||document.querySelector('a[href*="/files"]')}
  function inject(){
    try{
      var id=serverId();
      var have=document.querySelector('.nbx-nav,.nbx-fab');
      if(!id){document.querySelectorAll('.nbx-nav,.nbx-fab').forEach(function(n){n.remove()});return}
      if(have)return;
      var items=[['Plugins',function(){open()}],['Assistant',function(){window.nbOpenAssistant&&window.nbOpenAssistant()}],['Players',function(){window.nbOpenPlayers&&window.nbOpenPlayers()}],['Version',function(){window.nbOpenVersion&&window.nbOpenVersion()}]];
      var an=navAnchor();
      if(an&&an.parentNode){
        var cur=an;
        items.forEach(function(it){
          var a=document.createElement('a');a.className=an.className.replace(/\bactive\b/,'').trim()+' nbx-nav';a.href='#'+it[0].toLowerCase();a.textContent=it[0];
          a.addEventListener('click',function(e){e.preventDefault();it[1]()});cur.parentNode.insertBefore(a,cur.nextSibling);cur=a;
        });
      }else{
        items.forEach(function(it,i){
          var f=document.createElement('button');f.className='nbx-fab';f.textContent=it[0];
          f.style.bottom='calc(max(16px,env(safe-area-inset-bottom)) + '+(i*56)+'px)';
          f.addEventListener('click',it[1]);document.body.appendChild(f);
        });
      }
    }catch(e){}
  }
  new MutationObserver(inject).observe(document.documentElement,{childList:true,subtree:true});inject();
})();

/* ---------- Discord assistant (webhook notifications) ---------- */
(function(){
  function serverId(){var m=location.pathname.match(/^\/server\/([^\/]+)/);return m?m[1]:null}
  function cookie(n){var m=document.cookie.match(new RegExp('(?:^|; )'+n+'=([^;]*)'));return m?decodeURIComponent(m[1]):''}
  function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
  function api(method,body){
    var o={method:method,credentials:'same-origin',headers:{'Accept':'application/json','X-Requested-With':'XMLHttpRequest','X-XSRF-TOKEN':cookie('XSRF-TOKEN')}};
    if(body){o.body=JSON.stringify(body);o.headers['Content-Type']='application/json'}
    return fetch('/api/client/servers/'+serverId()+'/assistant',o).then(function(r){return r.json().catch(function(){return{}}).then(function(j){
      if(!r.ok){throw new Error((j.errors&&j.errors[0]&&j.errors[0].detail)||'Request failed ('+r.status+')')}return j})})
  }
  var back;
  function build(){
    if(back)return;
    back=document.createElement('div');back.className='nbp-back';back.hidden=true;
    back.innerHTML='<div class="nbp-modal nbp-small" role="dialog" aria-label="Discord assistant">'+
      '<div class="nbp-head"><h2>Discord Assistant</h2><button class="nbp-x" aria-label="Close">&times;</button></div>'+
      '<div class="nbp-form">'+
      '<p class="nbp-hint">सर्वर के status बदलने पर Discord channel में अपने आप message जाएगा। Discord में channel → Edit Channel → Integrations → Webhooks → New Webhook → Copy Webhook URL, फिर यहाँ paste करो।</p>'+
      '<label>Webhook URL</label><input class="nbp-wh" placeholder="https://discord.com/api/webhooks/...">'+
      '<label class="nbp-chk"><input type="checkbox" class="nbp-en"> Notifications चालू करो</label>'+
      '<label>कौन से events</label><div class="nbp-evs">'+
      ['start','stop','restart','kill'].map(function(e){return '<label class="nbp-chk"><input type="checkbox" value="'+e+'"> '+e+'</label>'}).join('')+
      '</div><button class="nbp-save">Save</button><button class="nbp-test">Send test message</button></div>'+
      '<div class="nbp-foot"></div></div>';
    document.body.appendChild(back);
    back.addEventListener('click',function(e){if(e.target===back||e.target.className==='nbp-x')close()});
    back.querySelector('.nbp-save').addEventListener('click',save);
    back.querySelector('.nbp-test').addEventListener('click',test);
  }
  function foot(t,bad){var f=back.querySelector('.nbp-foot');f.textContent=t||'';f.className='nbp-foot'+(bad?' bad':'')}
  function close(){back.hidden=true;document.body.style.overflow=''}
  function open(){
    build();back.hidden=false;document.body.style.overflow='hidden';foot('');
    api('GET').then(function(c){
      back.querySelector('.nbp-wh').value=c.webhookUrl||'';
      back.querySelector('.nbp-en').checked=!!c.enabled;
      back.querySelectorAll('.nbp-evs input').forEach(function(i){i.checked=c.events.indexOf(i.value)>=0});
    }).catch(function(e){foot(e.message,true)});
  }
  function payload(){
    return {webhookUrl:back.querySelector('.nbp-wh').value.trim(),enabled:back.querySelector('.nbp-en').checked,
      events:Array.prototype.map.call(back.querySelectorAll('.nbp-evs input:checked'),function(i){return i.value})};
  }
  function save(){api('PUT',payload()).then(function(){foot('Saved ✓')}).catch(function(e){foot(e.message,true)})}
  function test(){
    var p=payload();if(!p.webhookUrl){foot('पहले Webhook URL डालो।',true);return}
    fetch(p.webhookUrl,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'Panel Assistant',content:'✅ Test message from the panel'})})
      .then(function(r){foot(r.ok?'Test message भेज दिया। Discord चेक करो।':'Discord ने मना किया। URL जाँचो।',!r.ok)}).catch(function(){foot('Test नहीं हो पाया। Discord पर browser से request रुक सकती है, Save करके server start करके देखो।',true)});
  }
  function inject(){return;
    try{
      if(!serverId()){var o=document.querySelector('.nba-nav');if(o)o.remove();return}
      if(document.querySelector('.nba-nav'))return;
      var pl=document.querySelector('.nbp-nav');
      if(!pl)return;
      var a=document.createElement('a');a.className=pl.className+' nba-nav';a.href='#assistant';a.textContent='Assistant';
      a.addEventListener('click',function(e){e.preventDefault();open()});pl.parentNode.insertBefore(a,pl.nextSibling);
    }catch(e){}
  }
  window.nbOpenAssistant=open;
  new MutationObserver(inject).observe(document.documentElement,{childList:true,subtree:true});inject();
})();

/* ---------- Players + Version changer ---------- */
(function(){
  function serverId(){var m=location.pathname.match(/^\/server\/([^\/]+)/);return m?m[1]:null}
  function cookie(n){var m=document.cookie.match(new RegExp('(?:^|; )'+n+'=([^;]*)'));return m?decodeURIComponent(m[1]):''}
  function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
  function api(path,method,body){
    var o={method:method||'GET',credentials:'same-origin',headers:{'Accept':'application/json','X-Requested-With':'XMLHttpRequest','X-XSRF-TOKEN':cookie('XSRF-TOKEN')}};
    if(body){o.body=JSON.stringify(body);o.headers['Content-Type']='application/json'}
    return fetch('/api/client/servers/'+serverId()+path,o).then(function(r){return r.status===204?{}:r.json().catch(function(){return{}}).then(function(j){
      if(!r.ok)throw new Error((j.errors&&j.errors[0]&&j.errors[0].detail)||'Request failed ('+r.status+')');return j})})
  }
  function modal(title){
    var b=document.createElement('div');b.className='nbp-back';b.hidden=true;
    b.innerHTML='<div class="nbp-modal nbp-small" role="dialog" aria-label="'+esc(title)+'"><div class="nbp-head"><h2>'+esc(title)+'</h2><button class="nbp-x" aria-label="Close">&times;</button></div><div class="nbp-form nbm-body"></div><div class="nbp-foot"></div></div>';
    document.body.appendChild(b);
    b.addEventListener('click',function(e){if(e.target===b||e.target.className==='nbp-x')hide(b)});
    return b;
  }
  function show(b){b.hidden=false;document.body.style.overflow='hidden'}
  function hide(b){b.hidden=true;document.body.style.overflow=''}
  function foot(b,t,bad){var f=b.querySelector('.nbp-foot');f.textContent=t||'';f.className='nbp-foot'+(bad?' bad':'')}

  /* Players */
  var P;
  function openPlayers(){
    if(!P){P=modal('Player Manager')}
    show(P);render();
  }
  function render(){
    var body=P.querySelector('.nbm-body');body.innerHTML='<div class="nbp-msg">Loading…</div>';
    api('/players').then(function(j){
      body.innerHTML=
        '<label>नया player जोड़ो (Minecraft नाम)</label><div class="nbm-row"><input class="nbm-name" placeholder="Notch" maxlength="16"><select class="nbm-list"><option value="whitelist">Whitelist</option><option value="ops">Operator (OP)</option></select><button class="nbm-add">Add</button></div>'+
        '<label>Whitelist ('+j.whitelist.length+')</label>'+list(j.whitelist,'whitelist')+
        '<label>Operators ('+j.ops.length+')</label>'+list(j.ops,'ops');
      body.querySelector('.nbm-add').addEventListener('click',function(){
        var n=body.querySelector('.nbm-name').value.trim();if(!n)return;
        this.disabled=true;
        api('/players/add','POST',{name:n,list:body.querySelector('.nbm-list').value}).then(function(){foot(P,n+' जोड़ दिया। सर्वर restart करो।');render()})
          .catch(function(e){foot(P,e.message,true);body.querySelector('.nbm-add').disabled=false});
      });
      body.querySelectorAll('.nbm-del').forEach(function(b){b.addEventListener('click',function(){
        if(b.dataset.arm!=='1'){b.dataset.arm='1';b.textContent='Sure?';setTimeout(function(){b.dataset.arm='';b.textContent='Remove'},3000);return}
        api('/players/remove','POST',{list:b.dataset.l,uuid:b.dataset.u}).then(function(){render()}).catch(function(e){foot(P,e.message,true)});
      })});
    }).catch(function(e){body.innerHTML='<div class="nbp-msg bad">'+esc(e.message)+'</div>'});
  }
  function list(items,l){
    if(!items.length)return '<div class="nbp-msg">कोई नहीं।</div>';
    return items.map(function(p){return '<div class="nbm-item"><span>'+esc(p.name)+'</span><button class="nbm-del" data-l="'+l+'" data-u="'+esc(p.uuid)+'">Remove</button></div>'}).join('');
  }

  /* Version changer */
  var V;
  function openVersion(){
    if(!V){V=modal('Version Changer')}
    show(V);
    var body=V.querySelector('.nbm-body');body.innerHTML='<div class="nbp-msg">Paper versions लोड हो रहे हैं…</div>';
    api('/version/list').then(function(j){
      var opts=j.data.map(function(v){return '<option value="'+esc(v)+'">'+esc(v)+'</option>'}).join('');
      body.innerHTML='<label>Paper version</label><select class="nbm-ver">'+opts+'</select>'+
        '<label>Jar फाइल का नाम (Startup में जो है वही)</label><input class="nbm-jar" value="server.jar">'+
        '<div class="nbp-msg">Latest stable build डाउनलोड होगा और पुरानी jar बदल जाएगी। पहले Files से backup ले लेना।</div>'+
        '<button class="nbm-go">Change version</button>';
      body.querySelector('.nbm-go').addEventListener('click',function(){
        var b=this;if(b.dataset.arm!=='1'){b.dataset.arm='1';b.textContent='पक्का? फिर दबाओ';setTimeout(function(){b.dataset.arm='';b.textContent='Change version'},4000);return}
        b.disabled=true;b.textContent='Downloading…';
        api('/version/change','POST',{version:body.querySelector('.nbm-ver').value,jar:body.querySelector('.nbm-jar').value.trim()||'server.jar'})
          .then(function(r){foot(V,'Paper '+r.version+' लग गया। Server restart करो।');b.textContent='Done ✓'})
          .catch(function(e){foot(V,e.message,true);b.disabled=false;b.textContent='Change version'});
      });
    }).catch(function(e){body.innerHTML='<div class="nbp-msg bad">'+esc(e.message)+'</div>'});
  }

  function inject(){return;
    try{
      if(!serverId()){document.querySelectorAll('.nbm-nav').forEach(function(n){n.remove()});return}
      if(document.querySelector('.nbm-nav'))return;
      var a0=document.querySelector('.nba-nav');if(!a0)return;
      [['Players',openPlayers],['Version',openVersion]].forEach(function(x){
        var a=document.createElement('a');a.className=a0.className+' nbm-nav';a.href='#'+x[0].toLowerCase();a.textContent=x[0];
        a.addEventListener('click',function(e){e.preventDefault();x[1]()});a0.parentNode.insertBefore(a,a0.nextSibling);a0=a;
      });
    }catch(e){}
  }
  window.nbOpenPlayers=openPlayers;window.nbOpenVersion=openVersion;
  new MutationObserver(inject).observe(document.documentElement,{childList:true,subtree:true});inject();
})();

/* ---------- Scroll reveal animation: login scroll-unroll, dashboard curtain ---------- */
(function(){
  try{
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    var isAuth=/\/auth\//.test(location.pathname);
    var sc=document.createElement('div');sc.className='nb-scroll '+(isAuth?'in':'curtain');
    sc.innerHTML='<div class="nb-roll top"></div><div class="nb-roll bot"></div><div class="nb-brand">NEBULA</div>';
    document.documentElement.appendChild(sc);
    setTimeout(function(){sc.classList.add('go')},isAuth?50:0);
    setTimeout(function(){sc.remove()},1400);
  }catch(e){}
})();
