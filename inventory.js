
(() => {
  'use strict';
  const db=window.GVOS_DB;
  const byId=id=>document.getElementById(id);
  const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const norm=value=>String(value??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
  const chf=value=>new Intl.NumberFormat('de-CH',{style:'currency',currency:'CHF'}).format(Number(value)||0);
  const qtyFmt=value=>new Intl.NumberFormat('de-CH',{maximumFractionDigits:3}).format(Number(value)||0);
  const safeName=value=>String(value??'').trim().slice(0,500);
  const num=value=>{
    if(value===null||value===undefined||value==='')return null;
    if(typeof value==='number')return Number.isFinite(value)?value:null;
    const s=String(value).replace(/['’\s]/g,'').replace(',','.');
    const n=Number(s);return Number.isFinite(n)?n:null;
  };
  const state={user:null,owners:[],sites:[],items:[],events:[],products:[],sales:[],saleLines:[],quotes:[],quoteLines:[],saleDraft:[],locationTerms:{storage:[],shelf:[],module:[],category:[]},page:0,perPage:75,selected:new Set(),plan:null,busy:false};
  const isAdmin=()=>state.user?.role==='admin';
  let storageChoices=[];
  let storageActiveIndex=-1;
  const ownerName=id=>state.owners.find(x=>x.id===id)?.name||'–';
  const siteName=id=>id&&id!=='__unassigned__'?state.sites.find(x=>x.id===id)?.name||'Unbekannter Standort':'Standort ungeklärt';
  const productName=id=>state.products.find(x=>x.id===id)?.name||'';
  const lineValue=item=>Number(item.quantity||0)*Number(item.unit_value||0);
  const sortName=(a,b)=>a.localeCompare(b,'de-CH',{numeric:true});
  function message(text,type=''){
    const el=byId('invMessage');el.className='notice '+(type==='error'?'error':type==='success'?'success':'');
    el.textContent=text;el.classList.remove('hidden');el.scrollIntoView({block:'nearest',behavior:'smooth'});
  }
  function notifyError(error){message(error?.message||String(error),'error');console.error('Inventar',error);}
  function closeDialog(id){byId(id)?.close();}
  function openDialog(id){byId(id)?.showModal();}
  async function fetchAll(table,sort='created_at',ascending=true,fields='*'){
    const list=[];const batch=500;
    for(let start=0;start<25000;start+=batch){
      const {data,error}=await db.from(table).select(fields).order(sort,{ascending}).range(start,start+batch-1);
      if(error)throw error;
      list.push(...(data||[]));
      if(!data||data.length<batch)return list;
    }
    throw new Error('Mehr als 25’000 Datensätze. Bitte Datenabruf erweitern.');
  }
  async function refresh(){
    const [owners,sites,items,events,products,sales,saleLines,quotes,quoteLines,storages,shelves,modules,categories]=await Promise.all([
      fetchAll('inventory_owners','name'),fetchAll('inventory_sites','name'),
      fetchAll('inventory_items','name'),fetchAll('inventory_events','created_at',false),
      fetchAll('products','name',true,'id,name,quantity,object_type'),
      fetchAll('inventory_sales','created_at',false),fetchAll('inventory_sale_lines','position'),
      fetchAll('inventory_quotes','created_at',false),fetchAll('inventory_quote_lines','position'),
      fetchAll('inventory_storage_locations','name'),fetchAll('inventory_shelves','name'),
      fetchAll('inventory_modules','name'),fetchAll('inventory_categories','name')
    ]);
    Object.assign(state,{owners,sites,items,events,products,sales,saleLines,quotes,quoteLines,
      locationTerms:{storage:storages,shelf:shelves,module:modules,category:categories}});
    state.selected=new Set([...state.selected].filter(id=>items.some(x=>x.id===id)));
    updateSelectors();render();
  }
  function optionsHtml(items,selected=''){
    return items.map(item=>'<option value="'+esc(item.id)+'" '+(item.id===selected?'selected':'')+'>'+esc(item.name)+'</option>').join('');
  }
  function putOptions(id,items,initialText){
    const el=byId(id);if(!el)return;
    const prev=el.value;el.innerHTML=(initialText===null?'':'<option value="">'+esc(initialText)+'</option>')+optionsHtml(items,prev);
    if(prev&&items.some(x=>x.id===prev))el.value=prev;
  }

  const termKinds={storage:'Lagerort',shelf:'Regal / Fach',module:'Modul',category:'Kategorie'};
  function putLabelOptions(id,items,initialText){
    const el=byId(id);if(!el)return;
    const current=el.value;
    el.innerHTML='<option value="">'+esc(initialText)+'</option>'
      +items.map(t=>'<option value="'+esc(t.name)+'">'+esc(t.name)+'</option>').join('');
    if(current&&items.some(t=>t.name===current))el.value=current;
  }
  function updateSelectors(){
    ['invOwnerFilter','invMoveOwner','invEditOwner','invImportOwner'].forEach(id=>
      putOptions(id,state.owners,id==='invOwnerFilter'?'Alle':id==='invMoveOwner'?'Unverändert':null));
    putOptions('invSaleBuyerOwner',state.owners.filter(x=>x.active),'Anderer / neuer Käufer');
    const activeSites=state.sites.filter(x=>x.active);
    putOptions('invSiteFilter',[...activeSites,{id:'__unassigned__',name:'Standort ungeklärt (prüfen)'}],'Alle Standorte');
    putOptions('invMoveSite',activeSites,'Unverändert');
    putOptions('invEditSite',activeSites,null);
    storageChoices=state.locationTerms.storage.map(x=>x.name).sort(sortName);
    if(!byId('invStorageOptions').classList.contains('hidden'))renderStorageOptions();
    putLabelOptions('invShelfFilter',state.locationTerms.shelf,'Alle Regale / Fächer');
    putLabelOptions('invModuleFilter',state.locationTerms.module,'Alle Module');
    putLabelOptions('invEditStorage',state.locationTerms.storage,'Kein Lagerort');
    putLabelOptions('invEditShelf',state.locationTerms.shelf,'Kein Regal / Fach');
    putLabelOptions('invEditModule',state.locationTerms.module,'Kein Modul');
    putLabelOptions('invMoveStorage',state.locationTerms.storage,'Bisherigen Lagerort beibehalten');
    putLabelOptions('invMoveShelf',state.locationTerms.shelf,'Bisheriges Regal / Fach beibehalten');
    for(const [id,label] of [
      ['invMoveStorage','Lagerortzuordnung ausdrücklich entfernen'],
      ['invMoveShelf','Regal-/Fachzuordnung ausdrücklich entfernen']
    ])byId(id).insertAdjacentHTML('beforeend','<option value="__clear__">'+esc(label)+'</option>');
    putLabelOptions('invModuleAssignSelect',state.locationTerms.module,'Ohne Modul (Zuordnung entfernen)');
    const categories=state.locationTerms.category;
    putLabelOptions('invEditCategory',categories,'Ohne Kategorie');
    putOptions('invCategoryFilter',[...categories,{id:'__none__',name:'Ohne Kategorie'}],'Alle');
    putOptions('invEditRental',state.products,'Kein Mietobjekt');
  }

  function closeStorageOptions(){
    const menu=byId('invStorageOptions'),input=byId('invStorageFilter');
    menu.classList.add('hidden');
    input.setAttribute('aria-expanded','false');
    input.removeAttribute('aria-activedescendant');
    byId('invStorageToggle').setAttribute('aria-expanded','false');
    storageActiveIndex=-1;
  }
  function renderStorageOptions(){
    const menu=byId('invStorageOptions'),input=byId('invStorageFilter');
    const term=norm(input.value).replace(/[\s-]+/g,'');
    const matching=storageChoices.map((name,index)=>({name,index})).filter(item=>
      norm(item.name).replace(/[\s-]+/g,'').includes(term));
    // Keine riesige browserseitige Liste: weitere Treffer lassen sich durch Tippen eingrenzen.
    const visible=matching.slice(0,120);
    const clearOption=!term?'<button type="button" role="option" id="invStorageOptionAll" class="inv-storage-option" data-storage-index="-1">Alle Lagerorte</button>':'';
    const buttons=visible.map(({name,index})=>
      '<button type="button" role="option" id="invStorageOption'+index+'" class="inv-storage-option" data-storage-index="'+index+'">'+esc(name)+'</button>').join('');
    const hint=matching.length>visible.length
      ?'<p class="inv-storage-hint">Weitere Lagerorte vorhanden – Suchbegriff eingeben, um einzugrenzen.</p>'
      :'';
    menu.innerHTML=clearOption+buttons+(matching.length?hint:'<p class="inv-storage-hint">Kein passender Lagerort. Du kannst frei weitersuchen.</p>');
    storageActiveIndex=-1;
    input.removeAttribute('aria-activedescendant');
  }
  function openStorageOptions(){
    const menu=byId('invStorageOptions');
    renderStorageOptions();
    menu.classList.remove('hidden');
    byId('invStorageFilter').setAttribute('aria-expanded','true');
    byId('invStorageToggle').setAttribute('aria-expanded','true');
  }
  function chooseStorageOption(index){
    const input=byId('invStorageFilter');
    if(index!==-1&&!storageChoices[index])return;
    input.value=index===-1?'':storageChoices[index];
    closeStorageOptions();
    state.page=0;
    renderItems();
    setAdminView();
    input.focus({preventScroll:true});
  }
  function moveStorageOption(direction){
    const menu=byId('invStorageOptions');
    if(menu.classList.contains('hidden'))openStorageOptions();
    const options=[...menu.querySelectorAll('[data-storage-index]')];
    if(!options.length)return;
    storageActiveIndex=Math.max(0,Math.min(options.length-1,storageActiveIndex+direction));
    options.forEach((x,i)=>{
      x.classList.toggle('active',i===storageActiveIndex);
      x.setAttribute('aria-selected',i===storageActiveIndex?'true':'false');
    });
    const active=options[storageActiveIndex];
    byId('invStorageFilter').setAttribute('aria-activedescendant',active.id);
    active.scrollIntoView({block:'nearest'});
  }
  function setupStorageDropdown(){
    const input=byId('invStorageFilter'),toggle=byId('invStorageToggle'),menu=byId('invStorageOptions');
    input.addEventListener('focus',openStorageOptions);
    input.addEventListener('input',()=>{
      if(menu.classList.contains('hidden'))openStorageOptions();else renderStorageOptions();
    });
    input.addEventListener('keydown',event=>{
      if(event.key==='ArrowDown'||event.key==='ArrowUp'){
        event.preventDefault();
        moveStorageOption(event.key==='ArrowDown'?1:-1);
      }else if(event.key==='Enter'&&!menu.classList.contains('hidden')){
        const selected=menu.querySelectorAll('[data-storage-index]')[storageActiveIndex];
        if(selected){event.preventDefault();chooseStorageOption(Number(selected.dataset.storageIndex));}
        else closeStorageOptions();
      }else if(event.key==='Escape'||event.key==='Tab'){
        closeStorageOptions();
      }
    });
    toggle.addEventListener('click',()=>{
      if(!menu.classList.contains('hidden'))closeStorageOptions();
      else{input.focus({preventScroll:true});openStorageOptions();}
    });
    menu.addEventListener('pointerdown',event=>{
      if(event.target.closest('[data-storage-index]'))event.preventDefault();
    });
    menu.addEventListener('click',event=>{
      const option=event.target.closest('[data-storage-index]');
      if(option)chooseStorageOption(Number(option.dataset.storageIndex));
    });
    document.addEventListener('pointerdown',event=>{
      if(!event.target.closest('.inv-storage-combobox'))closeStorageOptions();
    });
  }
  function filteredItems(){
    const search=norm(byId('invSearch').value),owner=byId('invOwnerFilter').value,site=byId('invSiteFilter').value,
      storage=norm(byId('invStorageFilter').value),shelf=byId('invShelfFilter').value,
      module=byId('invModuleFilter').value,category=byId('invCategoryFilter').value,
      special=byId('invSpecialFilter').value;
    const categoryName=state.locationTerms.category.find(t=>t.id===category)?.name;
    return state.items.filter(x=>{
      if(owner&&x.owner_id!==owner)return false;
      if(site==='__unassigned__'&&x.site_id!==null)return false;
      if(site&&site!=='__unassigned__'&&x.site_id!==site)return false;
      const locationText=norm(x.storage_location);
      if(storage&&!locationText.includes(storage)&&
         !locationText.replace(/[\s-]+/g,'').includes(storage.replace(/[\s-]+/g,'')))return false;
      if(shelf&&x.shelf!==shelf)return false;
      if(module&&x.module!==module)return false;
      if(category&&(category==='__none__'?x.category!=null:x.category!==categoryName))return false;
      if(special==='in_stock'&&!(Number(x.quantity)>0))return false;
      if(special==='unit_value_zero'&&!(Number(x.quantity)>0&&Number(x.unit_value)===0))return false;
      if(special==='rental'&&!x.rental_product_id)return false;
      if(special==='unlinked'&&x.rental_product_id)return false;
      if(special==='review'&&x.value_status!=='needs_review')return false;
      if(search&&!norm([x.name,x.description,x.module,x.assortment,x.shelf,x.storage_location,x.inventory_code,ownerName(x.owner_id),siteName(x.site_id)].join(' ')).includes(search))return false;
      return true;
    }).sort((a,b)=>sortName(a.name,b.name));
  }
  function metricCard(label,value,subtitle){
    return '<div class="inv-kpi"><div class="inv-kpi-label">'+esc(label)+'</div><strong>'+esc(value)+'</strong><small>'+esc(subtitle)+'</small></div>';
  }
  function renderKpis(){
    const items=state.items;
    const total=items.reduce((a,x)=>a+lineValue(x),0);
    const unresolved=items.filter(x=>!x.site_id).length;
    byId('invLocationNotice').textContent=unresolved
      ?unresolved+' Inventarpositionen der Notfalltreffpunkte sind keinem der vier Standorte zugeordnet. Die bisherigen Ortsangaben bleiben als Lagerort erhalten. Mit «Standort ungeklärt» kannst du sie prüfen.'
      :'';
    byId('invLocationNotice').classList.toggle('hidden',unresolved===0);
    byId('invKpis').innerHTML=metricCard('Inventarwert',chf(total),'Berechnet aus allen Positionen')
     +metricCard('Positionen',qtyFmt(items.length),'Gesamtes Inventar')
     +metricCard('Eigentümer',qtyFmt(new Set(items.map(x=>x.owner_id)).size),'Mit Materialbestand')
     +metricCard('Werte prüfen',qtyFmt(items.filter(x=>x.value_status==='needs_review').length),'Unklare Bewertungen');
  }
  function renderItems(){
    const list=filteredItems(),pages=Math.max(1,Math.ceil(list.length/state.perPage));
    state.page=Math.min(state.page,pages-1);
    const begin=state.page*state.perPage,part=list.slice(begin,begin+state.perPage);
    const body=byId('invItemsBody');
    body.innerHTML=part.length?part.map(x=>{
      const detail=[x.description].filter(Boolean).map(esc).join(' · ');
      const val=x.value_status==='needs_review'?'<span class="inv-warning">Wert prüfen</span>':x.value_status==='calculated'?'<span class="inv-sub">Berechnet</span>':'';
      return '<tr><td class="inv-admin"><input type="checkbox" data-select="'+esc(x.id)+'" '+(state.selected.has(x.id)?'checked':'')+'></td>'
      +'<td><strong>'+esc(x.name)+'</strong><div class="inv-sub">'+detail+'</div>'+val+'</td>'
      +'<td>'+(x.site_id?esc(siteName(x.site_id)):'<span class="inv-warning">Standort ungeklärt</span>')+'</td>'
      +'<td>'+esc(x.storage_location||'–')+'</td>'
      +'<td>'+esc(x.shelf||'–')+'</td>'
      +'<td>'+esc(x.module||'–')+'</td>'
      +'<td>'+esc(ownerName(x.owner_id))+'</td><td class="inv-number">'+qtyFmt(x.quantity)+' '+esc(x.unit||'')+'</td>'
      +'<td class="inv-number">'+chf(x.unit_value)+'</td><td class="inv-number"><strong>'+chf(lineValue(x))+'</strong></td>'
      +'<td>'+(x.rental_product_id?'<span class="inv-link">'+esc(productName(x.rental_product_id)||'Mietobjekt')+'</span>':'<span class="inv-sub">Nur Inventar</span>')+'</td>'
      +'<td class="inv-admin"><div class="inv-row-actions"><button type="button" class="btn small" data-edit="'+esc(x.id)+'">Bearbeiten</button><button type="button" class="btn small inv-danger" data-delete="'+esc(x.id)+'" aria-label="Artikel '+esc(x.name)+' löschen">Löschen</button></div></td></tr>';
    }).join(''):'<tr><td colspan="12">Keine Positionen für diese Filter gefunden.</td></tr>';
    byId('invSelectedCount').textContent=state.selected.size;
    byId('invSellSelectedCount').textContent=state.selected.size;
    byId('invModuleSelectedCount').textContent=state.selected.size;
    byId('invSelectAll').checked=part.length>0&&part.every(x=>state.selected.has(x.id));
    byId('invListTotals').innerHTML='<strong>'+qtyFmt(list.length)+'</strong> Positionen · Wert der gefilterten Liste: <strong>'+chf(list.reduce((a,x)=>a+lineValue(x),0))+'</strong>';
    byId('invPageInfo').textContent='Seite '+(state.page+1)+' / '+pages;
    byId('invPrev').disabled=state.page===0;
    byId('invNext').disabled=state.page>=pages-1;
    if(!isAdmin())body.querySelectorAll('.inv-admin').forEach(el=>el.remove());
  }
  function grouped(kind){
    const groups=new Map();
    if(kind==='owner')state.owners.forEach(x=>groups.set(x.id,{id:x.id,name:x.name,lines:[],total:0,qty:0}));
    if(kind==='site')state.sites.filter(x=>x.active).forEach(x=>groups.set(x.id,{id:x.id,name:x.name,lines:[],total:0,qty:0}));
    state.items.forEach(x=>{
      const id=kind==='owner'?x.owner_id:kind==='site'?x.site_id:(x.category||'Ohne Kategorie');
      const name=kind==='owner'?ownerName(id):kind==='site'?siteName(id):String(id);
      if(!groups.has(id))groups.set(id,{id,name,lines:[],total:0,qty:0});
      const g=groups.get(id);g.lines.push(x);g.total+=lineValue(x);g.qty+=Number(x.quantity||0);
    });
    return [...groups.values()].sort((a,b)=>sortName(a.name,b.name));
  }
  function renderGroups(kind){
    const list=grouped(kind),isOwner=kind==='owner',dest=byId(isOwner?'invOwnersList':'invSitesList');
    dest.innerHTML='<div class="inv-table-scroll"><table class="inv-table"><thead><tr><th>'+(isOwner?'Eigentümer':'Standort')+'</th><th class="inv-number">Positionen</th><th class="inv-number">Bestand / Einheiten</th><th class="inv-number">Inventarwert</th><th>Auswertung</th></tr></thead><tbody>'
       +list.map(g=>'<tr><td><strong>'+esc(g.name)+'</strong></td><td class="inv-number">'+qtyFmt(g.lines.length)+'</td><td class="inv-number">'+qtyFmt(g.qty)+'</td><td class="inv-number"><strong>'+chf(g.total)+'</strong></td><td><button type="button" class="btn small" data-group="'+esc(kind)+'" data-id="'+esc(kind==='site'&&g.id===null?'__unassigned__':g.id)+'">PDF Materialliste</button> <button type="button" class="btn small" data-filtergroup="'+esc(kind)+'" data-id="'+esc(kind==='site'&&g.id===null?'__unassigned__':g.id)+'">Liste anzeigen</button></td></tr>').join('')
       +'</tbody></table></div>';
  }

  function renderLocationTerms(){
    const groups=[['storage','invStorageTermsList','invStorageTermCount','storage_location'],
      ['shelf','invShelfTermsList','invShelfTermCount','shelf'],
      ['module','invModuleTermsList','invModuleTermCount','module'],
      ['category','invCategoryTermsList','invCategoryTermCount','category']];
    for(const [kind,listId,countId,field] of groups){
      const terms=state.locationTerms[kind]||[];
      byId(countId).textContent='('+terms.length+')';
      const body=terms.map(t=>{
        const used=state.items.filter(x=>x[field]===t.name).length;
        const actions='<button type="button" class="btn small" data-term-view="'+esc(kind)+'" data-term-name="'+esc(t.name)+'">Artikel anzeigen</button>'
          +(isAdmin()?'<button type="button" class="btn small" data-term-action="rename" data-term-kind="'+kind+'" data-term-id="'+esc(t.id)+'">Umbenennen</button>'
          +(kind==='category'?'':'<button type="button" class="btn small" data-term-action="reclassify" data-term-kind="'+kind+'" data-term-id="'+esc(t.id)+'">Art ändern</button>')
          +'<button type="button" class="btn small inv-danger" data-term-action="delete" data-term-kind="'+kind+'" data-term-id="'+esc(t.id)+'" '+(used?'disabled title="Noch in Benutzung"':'')+'>Löschen</button>':'');
        return '<tr><td><strong>'+esc(t.name)+'</strong></td><td class="inv-number">'+qtyFmt(used)+'</td><td><div class="inv-term-actions">'+actions+'</div></td></tr>';
      }).join('');
      byId(listId).innerHTML='<div class="inv-table-scroll inv-term-table-wrap"><table class="inv-table inv-term-table">'
        +'<thead><tr><th>Bezeichnung</th><th class="inv-number">Artikel</th><th>Verwaltung</th></tr></thead><tbody>'
        +(body||'<tr><td colspan="3">Noch keine Einträge.</td></tr>')+'</tbody></table></div>';
    }
  }
  function filterByTerm(kind,name){
    if(!termKinds[kind])return;
    for(const id of ['invSearch','invStorageFilter','invOwnerFilter','invSiteFilter','invShelfFilter',
        'invModuleFilter','invCategoryFilter','invSpecialFilter'])byId(id).value='';
    if(kind==='category')byId('invCategoryFilter').value=state.locationTerms.category.find(t=>t.name===name)?.id||'';
    if(kind==='storage')byId('invStorageFilter').value=name;
    if(kind==='shelf')byId('invShelfFilter').value=name;
    if(kind==='module')byId('invModuleFilter').value=name;
    closeStorageOptions();
    state.page=0;
    setTab('items');renderItems();setAdminView();
  }
  function prepareLocationTerm(action,kind,id=null){
    if(!isAdmin()||!termKinds[kind])return;
    if(!['create','rename','reclassify','delete'].includes(action))return;
    const term=state.locationTerms[kind].find(x=>x.id===id);
    if(action!=='create'&&!term)return message('Lagerstruktur-Eintrag nicht mehr vorhanden. Bitte neu laden.','error');
    const names={create:'erfassen',rename:'umbenennen',reclassify:'neu zuordnen',delete:'löschen'};
    const usage=term?state.items.filter(i=>i[{storage:'storage_location',shelf:'shelf',module:'module',category:'category'}[kind]]===term.name).length:0;
    byId('invTermForm').reset();
    byId('invTermAction').value=action;byId('invTermKind').value=kind;byId('invTermId').value=term?.id||'';
    byId('invTermTitle').textContent=termKinds[kind]+' '+names[action];
    const nameBox=byId('invTermName');
    nameBox.value=term?.name||'';
    nameBox.readOnly=action==='delete';
    const move=action==='reclassify';
    byId('invTermTargetBox').classList.toggle('hidden',!move);
    byId('invTermTargetKind').required=move;
    byId('invTermTargetKind').innerHTML='<option value="">Bitte auswählen</option>'
      +Object.entries(termKinds).filter(([key])=>key!==kind&&key!=='category')
        .map(([key,label])=>'<option value="'+key+'">'+esc(label)+'</option>').join('');
    const destructive=move||action==='delete';
    byId('invTermConfirmBox').classList.toggle('hidden',!destructive);
    byId('invTermConfirm').required=destructive;
    byId('invTermConfirmText').textContent=move
      ?'Alle zugeordneten Artikel in das neue Feld verschieben. Andere bestehende Angaben dürfen nicht überschrieben werden.'
      :'Ich bestätige das Löschen dieses derzeit unbenutzten Eintrags.';
    let info='Neue Bezeichnung wird in der '+termKinds[kind]+'-Liste erfasst.';
    if(action==='rename')info=usage+' zugeordnete Artikel werden automatisch auf die neue Bezeichnung umgestellt. Bestände, Werte und Eigentümer bleiben gleich.';
    if(move)info=usage+' zugeordnete Artikel wechseln von «'+termKinds[kind]+'» in die gewählte Art. Bereits belegte Zielfelder werden nicht überschrieben; bei Konflikten wird der Vorgang vollständig abgebrochen.';
    if(action==='delete')info=usage?'Noch in '+usage+' Artikelpositionen verwendet – Löschen nicht möglich.':'Der Eintrag ist unbenutzt und kann gelöscht werden. Materialpositionen werden nicht entfernt.';
    byId('invTermInfo').textContent=info;
    byId('invTermError').classList.add('hidden');
    const save=byId('invTermSave');save.disabled=(action==='delete'&&usage>0);
    save.textContent=action==='create'?'Hinzufügen':action==='rename'?'Umbenennen':move?'Art ändern':'Löschen';
    openDialog('invTermDialog');
  }
  async function saveCategory(action,id,name){
    const table=db.from('inventory_categories');
    let request;
    if(action==='create')request=table.insert({name});
    else if(action==='rename')request=table.update({name}).eq('id',id);
    else if(action==='delete')request=table.delete().eq('id',id);
    else throw new Error('Ungültige Kategorieaktion.');
    const result=await request.select('id,name').single();
    if(result.error?.code==='23505')throw new Error('Diese Kategorie existiert bereits.');
    if(result.error?.code==='23503')throw new Error('Diese Kategorie wird noch von Artikeln verwendet.');
    return result;
  }
  async function saveLocationTerm(e){
    e.preventDefault();if(!isAdmin())return;
    const action=byId('invTermAction').value,kind=byId('invTermKind').value;
    const id=byId('invTermId').value||null;
    const errorBox=byId('invTermError'),button=byId('invTermSave');
    errorBox.classList.add('hidden');button.disabled=true;
    let completed=null;
    try{
      const payload={p_action:action,p_kind:kind,p_id:id,
        p_name:action==='delete'?null:byId('invTermName').value.trim(),
        p_target_kind:action==='reclassify'?byId('invTermTargetKind').value:null};
      const {data,error}=kind==='category'
        ?await saveCategory(action,id,payload.p_name)
        :await db.rpc('inventory_manage_location_term',payload);
      if(error)throw error;
      completed=data;
      closeDialog('invTermDialog');
      await refresh();setTab('locations');
      message((kind==='category'?'Kategorie aktualisiert: ':'Lagerstruktur aktualisiert: ')+(data.name||data.old_name||'Eintrag')+
        (data.affected?' · '+data.affected+' Artikelposition(en) angepasst.':''),'success');
    }catch(err){
      if(completed)message('Änderung ist gespeichert, aber die Aktualisierung fehlgeschlagen: '+(err?.message||err)+'. Bitte die Seite neu laden.','error');
      else{errorBox.textContent=err?.message||String(err);errorBox.classList.remove('hidden');}
    }finally{button.disabled=false;}
  }
  function prepareModuleAssignment(){
    if(!isAdmin())return;
    const items=state.items.filter(x=>state.selected.has(x.id));
    if(!items.length)return message('Bitte zuerst die Materialpositionen für die Modulzuordnung markieren.','error');
    if(items.length>2000)return message('Maximal 2’000 Positionen pro Modulzuordnung.','error');
    byId('invModuleAssignForm').reset();
    byId('invModuleAssignSummary').textContent=items.length+
      ' Materialposition(en) ausgewählt – Bestände bleiben unverändert.';
    byId('invModuleAssignError').classList.add('hidden');
    byId('invModuleAssignSave').disabled=false;
    if(items.length===1)byId('invModuleAssignSelect').value=items[0].module||'';
    openDialog('invModuleAssignDialog');
  }
  async function assignModuleBatch(e){
    e.preventDefault();if(!isAdmin())return;
    const ids=state.items.filter(x=>state.selected.has(x.id)).map(x=>x.id);
    const box=byId('invModuleAssignError'),button=byId('invModuleAssignSave');
    box.classList.add('hidden');button.disabled=true;let completed=null;
    try{
      const {data,error}=await db.rpc('inventory_assign_module_batch',{
        p_item_ids:ids,p_module:byId('invModuleAssignSelect').value||null
      });
      if(error)throw error;
      completed=data;closeDialog('invModuleAssignDialog');state.selected.clear();
      await refresh();setTab('items');
      message(data.count+' Artikelposition(en) einem Modul zugewiesen. Änderung im Journal protokolliert.','success');
    }catch(err){
      if(completed)message('Modulzuordnung gespeichert, aber die Anzeige konnte nicht aktualisiert werden: '+(err?.message||err),'error');
      else{box.textContent=err?.message||String(err);box.classList.remove('hidden');}
    }finally{button.disabled=false;}
  }
  function eventType(type){return ({ownership:'Eigentumsübertragung',relocation:'Standortwechsel',ownership_and_relocation:'Eigentum + Standort',adjustment:'Bestandskorrektur',deletion:'Artikel gelöscht',sale:'Verkauf / Ausbuchung',sale_cancellation:'Rechnungsstorno / Bestand zurückgebucht',module_assignment:'Modulzuordnung geändert'})[type]||type;}
  function renderEvents(){
    byId('invEventsBody').innerHTML=state.events.slice(0,2000).map(e=>{
      const from=ownerName(e.from_owner_id)+' / '+siteName(e.from_site_id);
      const to=e.action==='deletion'?'Entfernt':e.action==='sale'?'Verkauft / aus Inventar ausgebucht':e.action==='sale_cancellation'?'Wieder eingebucht: '+ownerName(e.to_owner_id)+' / '+siteName(e.to_site_id):ownerName(e.to_owner_id)+' / '+siteName(e.to_site_id);
      return '<tr><td>'+esc(new Date(e.created_at).toLocaleString('de-CH'))+'<div class="inv-sub">'+esc(e.batch_id.slice(0,8))+'</div></td><td>'+esc(eventType(e.action))+'</td><td>'+esc(e.item_name)+'</td><td class="inv-number">'+qtyFmt(e.quantity)+'</td><td class="inv-number">'+chf(Number(e.quantity)*Number(e.unit_value))+'</td><td><span class="inv-sub">'+esc(from)+'</span><div>→ '+esc(to)+'</div></td><td>'+esc(e.note||'')+'</td></tr>';
    }).join('')||'<tr><td colspan="7">Noch keine Bewegungen vorhanden.</td></tr>';
  }
  function render(){renderKpis();renderItems();renderGroups('owner');renderGroups('site');renderLocationTerms();renderEvents();renderSales();renderQuotes();setAdminView();}
  function setAdminView(){
    document.querySelectorAll('.inv-admin').forEach(el=>el.classList.toggle('hidden',!isAdmin()));
  }
  function setTab(name){
    document.querySelectorAll('.inv-tab').forEach(x=>x.classList.toggle('active',x.dataset.tab===name));
    ['items','owners','sites','locations','sales','events'].forEach(tab=>byId('inv'+tab[0].toUpperCase()+tab.slice(1)+'Tab').classList.toggle('hidden',name!==tab));
  }
  function applyGroupFilter(type,id){
    byId('invOwnerFilter').value=type==='owner'?id:'';
    byId('invSiteFilter').value=type==='site'?id:'';
    byId('invCategoryFilter').value='';byId('invSearch').value='';byId('invStorageFilter').value='';
    byId('invShelfFilter').value='';byId('invModuleFilter').value='';byId('invSpecialFilter').value='';
    state.page=0;setTab('items');renderItems();
    document.querySelector('.inv-panel')?.scrollIntoView({behavior:'smooth'});
  }
  function editItem(id){
    if(!isAdmin())return;
    const item=state.items.find(x=>x.id===id);
    byId('invItemForm').reset();
    byId('invItemId').value=item?.id||'';
    byId('invItemTitle').textContent=item?'Material bearbeiten':'Material erfassen';
    const f={invEditName:'name',invEditDescription:'description',invEditCategory:'category',invEditModule:'module',
       invEditQty:'quantity',invEditUnit:'unit',invEditValue:'unit_value',invEditValueStatus:'value_status',
       invEditOwner:'owner_id',invEditSite:'site_id',invEditStorage:'storage_location',invEditShelf:'shelf',
       invEditAssortment:'assortment',invEditSupplier:'supplier',invEditRental:'rental_product_id',invEditNote:'note'};
    for(const [field,key] of Object.entries(f))byId(field).value=item?.[key]??(key==='unit'?'Stk.':key==='value_status'?'confirmed':'');
    if(!item){
      byId('invEditOwner').value=state.owners.find(x=>x.name==='ZSO BSW')?.id||state.owners[0]?.id||'';
      byId('invEditSite').value=state.sites.find(x=>x.active)?.id||'';
    }
    ['invEditQty','invEditOwner','invEditSite','invEditStorage','invEditShelf'].forEach(x=>byId(x).disabled=!!item);
    byId('invItemEditHint').classList.toggle('hidden',!item);
    byId('invAdjustBtn').classList.toggle('hidden',!item);
    openDialog('invItemDialog');
  }
  async function saveItem(e){
    e.preventDefault();if(!isAdmin())return;
    const id=byId('invItemId').value;
    const record={
      name:safeName(byId('invEditName').value),
      description:byId('invEditDescription').value.trim()||null,
      category:byId('invEditCategory').value.trim()||null,
      module:byId('invEditModule').value.trim()||null,
      unit:byId('invEditUnit').value.trim()||'Stk.',
      unit_value:Math.round((num(byId('invEditValue').value)||0)*100)/100,
      value_status:byId('invEditValueStatus').value,
      assortment:byId('invEditAssortment').value.trim()||null,
      supplier:byId('invEditSupplier').value.trim()||null,
      rental_product_id:byId('invEditRental').value||null,
      note:byId('invEditNote').value.trim()||null,
      updated_at:new Date().toISOString()
    };
    if(!record.name) return message('Materialbezeichnung ist erforderlich.','error');
    if(!id){
      Object.assign(record,{
        quantity:num(byId('invEditQty').value),owner_id:byId('invEditOwner').value,
        site_id:byId('invEditSite').value,storage_location:byId('invEditStorage').value.trim()||null,
        shelf:byId('invEditShelf').value.trim()||null
      });
      if(record.quantity===null||record.quantity<0||!record.owner_id||!record.site_id)throw new Error('Bitte Menge, Eigentümer und Standort erfassen.');
    }
    const req=id?db.from('inventory_items').update(record).eq('id',id):db.from('inventory_items').insert(record);
    const {error}=await req;if(error)throw error;
    closeDialog('invItemDialog');await refresh();message('Inventarposition gespeichert.','success');
  }
  async function adjustQty(){
    const id=byId('invItemId').value;if(!id||!isAdmin())return;
    const item=state.items.find(x=>x.id===id);closeDialog('invItemDialog');
    const newQty=prompt('Neuer Bestand für «'+item.name+'» (aktuell '+qtyFmt(item.quantity)+'):');
    if(newQty===null)return;
    const value=num(newQty);if(value===null||value<0)return message('Ungültige Bestandsmenge.','error');
    const reason=prompt('Grund für die Bestandskorrektur (wird protokolliert):');
    if(reason===null)return;
    if(reason.trim().length<3)return message('Bitte einen Korrekturgrund mit mindestens 3 Zeichen erfassen.','error');
    const {error}=await db.rpc('inventory_adjust_quantity',{p_item:id,p_quantity:value,p_note:reason.trim()});
    if(error)throw error;
    await refresh();message('Bestand korrigiert und protokolliert.','success');
  }
  function prepareDelete(id){
    if(!isAdmin())return;
    const item=state.items.find(x=>x.id===id);
    if(!item)return message('Der Artikel ist nicht mehr vorhanden.','error');
    byId('invDeleteId').value=item.id;
    byId('invDeleteReason').value='';
    byId('invDeleteError').textContent='';
    byId('invDeleteError').classList.add('hidden');
    byId('invDeleteSummary').textContent='«'+item.name+'» · '+qtyFmt(item.quantity)+' '+(item.unit||'Stk.')
      +' · '+ownerName(item.owner_id)+' · Inventarwert '+chf(lineValue(item))
      +(item.rental_product_id?' · Mit Mietobjekt verknüpft (Mietobjekt bleibt bestehen)':'');
    openDialog('invDeleteDialog');
  }
  async function saveDelete(e){
    e.preventDefault();
    if(!isAdmin())return;
    const id=byId('invDeleteId').value;
    const reason=byId('invDeleteReason').value.trim();
    const errorBox=byId('invDeleteError');
    errorBox.classList.add('hidden');
    if(reason.length<3){
      errorBox.textContent='Bitte einen Löschgrund mit mindestens 3 Zeichen angeben.';
      errorBox.classList.remove('hidden');
      return;
    }
    const button=byId('invDeleteSave');
    button.disabled=true;
    try{
      const {data,error}=await db.rpc('inventory_delete_item',{p_item:id,p_note:reason});
      if(error)throw error;
      closeDialog('invDeleteDialog');
      state.selected.delete(id);
      await refresh();
      message('Artikel «'+(data?.item_name||'')+'» gelöscht und im Bewegungsjournal protokolliert.','success');
    }catch(err){
      errorBox.textContent=err?.message||String(err);
      errorBox.classList.remove('hidden');
    }finally{
      button.disabled=false;
    }
  }
  function moveSelection(){
    if(!isAdmin())return;
    const selected=state.items.filter(x=>state.selected.has(x.id));
    if(!selected.length)return message('Bitte mindestens eine Materialposition auswählen.','error');
    if(selected.length>2000)return message('Pro Vorgang sind maximal 2’000 Positionen möglich.','error');
    byId('invMoveForm').reset();
    const single=selected.length===1;
    const empty=single&&Number(selected[0].quantity)===0;
    byId('invMoveSelected').textContent=single
      ? selected[0].name+' · Bestand '+qtyFmt(selected[0].quantity)+(empty?' · Nur Eigentümer-/Standortzuordnung (Bestand bleibt 0)':'')
      :selected.length+' ausgewählte Materialpositionen (jeweils gesamter Bestand, inklusive Positionen mit Bestand 0)';
    byId('invMoveQtyBox').classList.toggle('hidden',!single||empty);
    byId('invMoveQty').disabled=!single||empty;
    byId('invMoveQty').value=single&&!empty?selected[0].quantity:'';
    byId('invMoveQty').max=single&&!empty?selected[0].quantity:'';
    openDialog('invMoveDialog');
  }
  async function saveMove(e){
    e.preventDefault();if(!isAdmin())return;
    const selected=state.items.filter(x=>state.selected.has(x.id));
    if(!selected.length)throw new Error('Bitte mindestens eine Materialposition auswählen.');
    const lines=selected.map(x=>({id:x.id,quantity:selected.length===1&&Number(x.quantity)>0?num(byId('invMoveQty').value):Number(x.quantity)}));
    if(lines.some((line,i)=>line.quantity===null||line.quantity<0||line.quantity>Number(selected[i].quantity)||(line.quantity===0&&Number(selected[i].quantity)!==0)))
      throw new Error('Bitte eine gültige Menge angeben. Bestand 0 darf nur als vollständige Eigentümer-/Standortzuordnung übertragen werden.');
    const payload={
      p_lines:lines,p_new_owner:byId('invMoveOwner').value||null,p_new_site:byId('invMoveSite').value||null,
      p_storage_location:byId('invMoveStorage').value.trim()||null,
      p_shelf:byId('invMoveShelf').value.trim()||null,
      p_note:byId('invMoveNote').value.trim()||null
    };
    byId('invMoveSave').disabled=true;
    try{
      const {data,error}=await db.rpc('inventory_transfer_batch',payload);
      if(error)throw error;
      closeDialog('invMoveDialog');state.selected.clear();await refresh();
      message(data.count+' Materialposition(en) übertragen/verschoben. Vorgang: '+String(data.batch_id).slice(0,8),'success');
    }finally{byId('invMoveSave').disabled=false;}
  }
  async function addGroup(type){
    if(!isAdmin())return;
    const label=type==='owner'?'Eigentümer':'Standort',table=type==='owner'?'inventory_owners':'inventory_sites';
    const input=prompt('Neuer '+label+':');if(input===null)return;
    const name=input.trim();if(name.length<2)return message(label+' muss mindestens 2 Zeichen enthalten.','error');
    if((type==='owner'?state.owners:state.sites).some(x=>norm(x.name)===norm(name)))return message(label+' existiert bereits.','error');
    const {error}=await db.from(table).insert({name});
    if(error)throw error;await refresh();message(label+' «'+name+'» erstellt.','success');
  }



  function showArchived(){return !!byId('invShowArchivedDocuments')?.checked;}
  function renderQuotes(){
    const records=state.quotes.filter(q=>showArchived()||!q.deleted_at);
    byId('invQuotesBody').innerHTML=records.length?records.map(q=>{
      const deleted=!!q.deleted_at;
      const invoice=q.sale_id?state.sales.find(s=>s.id===q.sale_id):null;
      let status=deleted?'Gelöscht':q.status==='converted'?'In Rechnung umgewandelt':'Offen';
      if(!deleted&&q.status==='converted'&&invoice?.status==='cancelled')status='Rechnung storniert';
      const buttons='<button type="button" class="btn small" data-quote-pdf="'+esc(q.id)+'">PDF-Angebot</button>'
        +(!deleted&&q.status==='open'?'<button type="button" class="btn small" data-quote-edit="'+esc(q.id)+'">Bearbeiten</button>'
          +'<button type="button" class="btn small primary" data-quote-convert="'+esc(q.id)+'">In Rechnung umwandeln</button>':'')
        +(!deleted?'<button type="button" class="btn small inv-danger" data-document-action="hide_quote" data-doc-id="'+esc(q.id)+'">Löschen</button>':'');
      return '<tr class="'+(deleted?'inv-archived-row':'')+'"><td><strong>'+esc(q.quote_no)+'</strong>'
        +'<div class="inv-sub">'+esc(q.quote_date)+'</div></td>'
        +'<td>'+esc(q.seller_name)+'</td><td>'+esc(q.buyer_name)+'</td>'
        +'<td>'+esc(q.valid_until)+'</td><td class="inv-number">'+chf(q.total)+'</td>'
        +'<td>'+esc(status)+(q.status==='converted'&&q.sale_id?'<div class="inv-sub">'+esc(invoice?.invoice_no||'')+'</div>':'')
        +(deleted?'<div class="inv-sub">'+esc(q.deletion_reason||'')+'</div>':'')+'</td>'
        +'<td class="inv-quote-actions">'+buttons+'</td></tr>';
    }).join(''):'<tr><td colspan="7">Keine Angebote vorhanden.</td></tr>';
  }
  function renderSales(){
    const records=state.sales.filter(x=>showArchived()||!x.deleted_at);
    byId('invSalesBody').innerHTML=records.length?records.map(s=>{
      const cancelled=s.status==='cancelled',deleted=!!s.deleted_at;
      const status=deleted?'Gelöscht (storniert)':cancelled?'Storniert':'Offen / gebucht';
      const buttons='<button type="button" class="btn small" data-sale-pdf="'+esc(s.id)+'">PDF-Rechnung</button>'
        +(cancelled?'<button type="button" class="btn small" data-sale-cancellation-pdf="'+esc(s.id)+'">Stornobeleg</button>':'')
        +(!deleted&&!cancelled?'<button type="button" class="btn small inv-danger" data-document-action="cancel_sale" data-doc-id="'+esc(s.id)+'">Stornieren</button>':'')
        +(!deleted&&cancelled?'<button type="button" class="btn small inv-danger" data-document-action="hide_sale" data-doc-id="'+esc(s.id)+'">Löschen</button>':'');
      return '<tr class="'+(deleted?'inv-archived-row':'')+'"><td><strong>'+esc(s.invoice_no)+'</strong>'
        +'<div class="inv-sub">'+esc(s.invoice_date)+'</div></td>'
        +'<td>'+esc(s.seller_name)+'</td><td>'+esc(s.buyer_name)+'</td>'
        +'<td class="inv-number">'+chf(s.discount_amount)+'</td>'
        +'<td class="inv-number"><strong>'+chf(s.total)+'</strong></td>'
        +'<td>'+esc(status)+(cancelled?'<div class="inv-sub">'+esc(s.cancellation_reason||'')+'</div>':'')+'</td>'
        +'<td class="inv-quote-actions">'+buttons+'</td></tr>';
    }).join(''):'<tr><td colspan="7">Keine Rechnungen vorhanden.</td></tr>';
  }

  const documentActionLabels={
    cancel_sale:{title:'Rechnung stornieren',action:'inventory_cancel_sale',
      message:'Die verkauften Mengen werden dem Inventar wieder hinzugefügt. Die Rechnung bleibt als storniert erhalten.',
      confirm:'Ich bestätige die Stornierung und die Rückbuchung des Inventarbestands.',
      button:'Rechnung stornieren'},
    hide_sale:{title:'Stornierte Rechnung löschen',action:'inventory_hide_sale',
      message:'Die Rechnung verschwindet aus der Standardübersicht. Sie bleibt mit Rechnungsnummer und Stornierung im Archiv gespeichert. Der Bestand wird nicht nochmals verändert.',
      confirm:'Ich bestätige das Entfernen der stornierten Rechnung aus der Standardübersicht.',
      button:'Stornierte Rechnung löschen'},
    hide_quote:{title:'Angebot löschen',action:'inventory_hide_quote',
      message:'Das Angebot verschwindet aus der Standardübersicht, bleibt jedoch im Archiv nachvollziehbar. Kein Materialbestand wird verändert.',
      confirm:'Ich bestätige das Löschen dieses Angebots.',
      button:'Angebot löschen'}
  };
  function prepareDocumentAction(type,id){
    if(!isAdmin())return;
    const conf=documentActionLabels[type];
    const document=type==='hide_quote'?state.quotes.find(q=>q.id===id):state.sales.find(x=>x.id===id);
    if(!conf||!document)return message('Beleg nicht gefunden. Bitte die Liste aktualisieren.','error');
    if(document.deleted_at)return message('Dieser Beleg wurde bereits gelöscht.','error');
    if(type==='cancel_sale'&&document.status!=='issued')return message('Diese Rechnung ist bereits storniert.','error');
    if(type==='hide_sale'&&document.status!=='cancelled')return message('Rechnung zuerst stornieren, damit der Bestand wieder eingebucht wird.','error');
    byId('invDocumentActionForm').reset();
    byId('invDocumentActionType').value=type;
    byId('invDocumentActionId').value=id;
    byId('invDocumentActionTitle').textContent=conf.title;
    byId('invDocumentActionDetails').textContent=
      (type==='hide_quote'?document.quote_no:document.invoice_no)
      +' · '+document.buyer_name+' · '+chf(document.total);
    byId('invDocumentActionNotice').textContent=conf.message;
    byId('invDocumentActionConfirmText').textContent=conf.confirm;
    byId('invDocumentActionSave').textContent=conf.button;
    byId('invDocumentActionSave').disabled=false;
    byId('invDocumentActionError').classList.add('hidden');
    openDialog('invDocumentActionDialog');
  }
  async function performDocumentAction(e){
    e.preventDefault();
    if(!isAdmin())return;
    const type=byId('invDocumentActionType').value,conf=documentActionLabels[type];
    const id=byId('invDocumentActionId').value,reason=byId('invDocumentActionReason').value.trim();
    const errBox=byId('invDocumentActionError'),button=byId('invDocumentActionSave');
    errBox.classList.add('hidden');
    if(!conf)return;
    if(reason.length<5){errBox.textContent='Bitte mindestens 5 Zeichen für den Grund eingeben.';errBox.classList.remove('hidden');return;}
    button.disabled=true;
    let completed=null;
    try{
      const payload=type==='hide_quote'
        ?{p_quote_id:id,p_reason:reason}
        :{p_sale_id:id,p_reason:reason};
      const {data,error}=await db.rpc(conf.action,payload);
      if(error)throw error;
      completed=data;
      closeDialog('invDocumentActionDialog');
      await refresh();
      setTab('sales');
      const number=type==='hide_quote'?data.quote_no:data.invoice_no;
      const msg=type==='cancel_sale'
        ?'Rechnung '+number+' storniert. '+data.restored_positions+' Position(en) wurden dem Inventar wieder eingebucht. Der Stornobeleg ist verfügbar.'
        :(type==='hide_sale'?'Rechnung ':'Angebot ')+number+' aus der Standardübersicht entfernt. Im Archiv bleibt der Vorgang erhalten.';
      message(msg,'success');
      if(type==='cancel_sale'){
        try{cancellationPdf(id);}
        catch(pdfError){message('Rechnung storniert und Material eingebucht. Stornobeleg-PDF konnte nicht heruntergeladen werden: '+(pdfError.message||pdfError)+'. Über das Archiv erneut laden.','error');}
      }
    }catch(err){
      const msg=err?.message||String(err);
      if(completed)message('Aktion wurde bereits ausgeführt. Aktualisierung fehlgeschlagen: '+msg+'. Bitte die Seite neu laden und nicht nochmals ausführen.','error');
      else {errBox.textContent=msg;errBox.classList.remove('hidden');}
    }finally{button.disabled=false;}
  }

  function prepareSale(quoteId=null){
    if(!isAdmin())return;
    const existing=typeof quoteId==='string'?state.quotes.find(q=>q.id===quoteId):null;
    if(quoteId&&typeof quoteId==='string'&&(!existing||existing.status!=='open'))
      return message('Angebot kann nicht mehr bearbeitet werden.','error');
    const previousLines=existing?state.quoteLines.filter(x=>x.quote_id===existing.id).sort((a,b)=>a.position-b.position):[];
    if(existing&&previousLines.some(x=>!x.item_id||!state.items.some(i=>i.id===x.item_id)))
      return message('Mindestens ein Angebotsartikel existiert nicht mehr im Inventar. Das PDF bleibt verfügbar, aber das Angebot kann so nicht bearbeitet werden.','error');
    const lines=existing?previousLines.map(x=>state.items.find(i=>i.id===x.item_id))
      :state.items.filter(x=>state.selected.has(x.id));
    if(!lines.length)return message('Bitte zuerst Materialpositionen für den Verkauf auswählen.','error');
    if(lines.length>100)return message('Pro Beleg sind höchstens 100 Positionen möglich.','error');
    if(lines.some(x=>Number(x.quantity)<=0))return message('Material ohne Bestand kann nicht verkauft werden. Bitte Auswahl prüfen.','error');
    const owners=new Set(lines.map(x=>x.owner_id));
    if(owners.size!==1)return message('Bitte pro bisherigem Eigentümer eine separate Rechnung erstellen. Nach Eigentümer filtern und neu auswählen.','error');
    const seller=[...owners][0];
    state.saleDraft=lines.map(x=>{
      const prior=previousLines.find(q=>q.item_id===x.id);
      return {id:x.id,quantity:Number(prior?.quantity??x.quantity),unit_price:Number(prior?.sale_unit_price??x.unit_value),
        note:prior?.article_note||''};
    });
    byId('invSaleForm').reset();
    byId('invQuoteEditId').value=existing?.id||'';
    byId('invSaleDocumentType').value='quote';
    byId('invSaleDocumentType').disabled=!!existing;
    const today=new Date().toLocaleDateString('sv-SE');
    const until=new Date();until.setDate(until.getDate()+30);
    byId('invSaleInvoiceDate').value=existing?.quote_date||today;
    byId('invQuoteValidUntil').value=existing?.valid_until||until.toLocaleDateString('sv-SE');
    byId('invSaleSeller').value=ownerName(seller);
    const previous=existing||state.quotes.find(q=>q.seller_owner_id===seller)||state.sales.find(s=>s.seller_owner_id===seller);
    byId('invSaleSellerAddress').value=previous?.seller_address||'';
    if(existing){
      byId('invSaleBuyerOwner').value=existing.buyer_owner_id||'';
      byId('invSaleBuyerName').value=existing.buyer_name||'';
      byId('invSaleBuyerAddress').value=existing.buyer_address||'';
      byId('invSaleBuyerReference').value=existing.buyer_reference||'';
      byId('invSalePaymentDays').value=existing.payment_days;
      byId('invSalePaymentDetails').value=existing.payment_details||'';
      byId('invSaleGeneralNote').value=existing.general_note||'';
      byId('invSaleVat').value=String(Number(existing.vat_rate));
    }
    byId('invSaleSelected').textContent=(existing?existing.quote_no+' bearbeiten · ':'')+lines.length+' Materialposition(en) · Verkäufer: '+ownerName(seller)
      +(lines.some(x=>x.rental_product_id)?' · Achtung: Verknüpfte Mietobjekte müssen gegebenenfalls separat in der Vermietung angepasst werden.':'');
    byId('invSaleDiscount').value=existing?String(existing.discount_amount):'0';
    byId('invSaleDiscountType').value='chf';
    if(!existing)byId('invSalePaymentDays').value='30';
    byId('invSaleError').classList.add('hidden');byId('invSaleError').textContent='';
    byId('invSaleLines').innerHTML=lines.map((x,i)=>
      '<tr><td><strong>'+esc(x.name)+'</strong><div class="inv-sub">'+esc([x.description,siteName(x.site_id),x.storage_location].filter(Boolean).join(' · '))+'</div></td>'
      +'<td class="inv-number">'+qtyFmt(x.quantity)+' '+esc(x.unit)+'</td>'
      +'<td><input type="number" aria-label="Menge '+esc(x.name)+'" min="0.001" max="'+esc(x.quantity)+'" step="0.001" required data-sale-qty="'+i+'" value="'+esc(state.saleDraft[i].quantity)+'"></td>'
      +'<td><input type="number" aria-label="Preis '+esc(x.name)+'" min="0" step="0.01" required data-sale-price="'+i+'" value="'+esc(state.saleDraft[i].unit_price.toFixed(2))+'"></td>'
      +'<td class="inv-number"><strong data-sale-total="'+i+'">'+chf(saleLineCents(state.saleDraft[i])/100)+'</strong></td>'
      +'<td><textarea aria-label="Notiz '+esc(x.name)+'" data-sale-note="'+i+'" rows="2" maxlength="1000" placeholder="Optional">'+esc(state.saleDraft[i].note)+'</textarea></td></tr>'
    ).join('');
    updateSaleDocumentType();
    renderSaleTotals();openDialog('invSaleDialog');
  }

  function updateSaleDocumentType(){
    const quote=byId('invSaleDocumentType').value==='quote';
    const editing=!!byId('invQuoteEditId').value;
    byId('invQuoteValidBox').classList.toggle('hidden',!quote);
    byId('invQuoteValidUntil').required=quote;
    byId('invSaleDocumentDateLabel').textContent=quote?'Angebotsdatum *':'Rechnungsdatum *';
    byId('invSaleTitle').textContent=quote?(editing?'Angebot bearbeiten':'Angebot erstellen'):'Verkauf buchen und Rechnung erstellen';
    byId('invSaleConfirmLabel').textContent=quote
      ?'Ich bestätige das Angebot (noch keine Bestandsausbuchung oder Reservierung).'
      :'Ich bestätige den Verkauf und die definitive Ausbuchung der gewählten Bestände.';
    byId('invSaleSave').textContent=quote?(editing?'Änderungen am Angebot speichern und PDF erstellen':'Angebot speichern und PDF erstellen')
      :'Verkauf buchen und PDF-Rechnung erstellen';
    byId('invSaleInfo').textContent=quote
      ?'Ein Angebot reserviert kein Material und verändert keine Bestände. Es kann bis zur Umwandlung in eine Rechnung bearbeitet werden.'
      :'Die Rechnung bucht die gewählten Mengen endgültig aus dem Inventar aus. Die Bestände werden vor der Buchung geprüft.';
    renderSaleTotals();
  }
  function onSaleBuyerSelect(){
    const id=byId('invSaleBuyerOwner').value;
    if(!id){byId('invSaleBuyerName').value='';byId('invSaleBuyerAddress').value='';return;}
    byId('invSaleBuyerName').value=ownerName(id);
    const last=state.sales.find(s=>s.buyer_owner_id===id);
    byId('invSaleBuyerAddress').value=last?.buyer_address||'';
  }
  function onSaleLineInput(e){
    const el=e.target;
    let key=null;
    if(el.dataset.saleQty!==undefined)key='quantity';
    if(el.dataset.salePrice!==undefined)key='unit_price';
    if(el.dataset.saleNote!==undefined)key='note';
    if(!key)return;
    const i=Number(el.dataset.saleQty??el.dataset.salePrice??el.dataset.saleNote);
    if(!state.saleDraft[i])return;
    state.saleDraft[i][key]=key==='note'?el.value:num(el.value);
    if(key!=='note'){
      const ln=state.saleDraft[i],amount=saleLineCents(ln)/100;
      const target=byId('invSaleLines').querySelector('[data-sale-total="'+i+'"]');
      if(target)target.textContent=Number.isFinite(amount)&&amount>=0?chf(amount):'–';
      renderSaleTotals();
    }
  }
  // Geldbeträge in Rappen berechnen, damit drei Nachkommastellen bei Mengen
  // und zwei bei Einzelpreisen keine schleichenden Gleitkommadifferenzen erzeugen.
  function saleLineCents(x){
    return Math.round(Math.round(Number(x.quantity)*1000)*Math.round(Number(x.unit_price)*100)/1000);
  }
  function saleAmounts(){
    const subtotalCents=state.saleDraft.reduce((a,x)=>a+saleLineCents(x),0);
    const raw=num(byId('invSaleDiscount').value),percent=byId('invSaleDiscountType').value==='percent';
    const discountCents=raw===null?NaN:percent?Math.round(subtotalCents*raw/100):Math.round(raw*100);
    const rate=num(byId('invSaleVat').value);
    const vatCents=rate===null?null:Math.round((subtotalCents-discountCents)*Math.round(rate*10)/1000);
    return {subtotal:subtotalCents/100,discount:discountCents/100,
      vat:vatCents===null?null:vatCents/100,rate,
      total:vatCents===null?null:(subtotalCents-discountCents+vatCents)/100};
  }
  function renderSaleTotals(){
    const a=saleAmounts(),valid=Number.isFinite(a.subtotal)&&Number.isFinite(a.discount)&&a.discount>=0&&a.discount<=a.subtotal;
    byId('invSaleTotals').innerHTML='<div>Zwischensumme <strong>'+chf(a.subtotal)+'</strong></div>'
      +'<div>Gesamtrabatt <strong>– '+(valid?chf(a.discount):'ungültig')+'</strong></div>'
      +'<div>MWST '+(a.rate===null?'(bitte wählen)':'('+qtyFmt(a.rate)+' %)')+' <strong>'+(a.vat===null?'–':chf(a.vat))+'</strong></div>'
      +'<div class="inv-sale-grand">'+(byId('invSaleDocumentType').value==='quote'?'Angebotssumme':'Rechnungsbetrag')+' <strong>'+(a.total===null||!valid?'–':chf(a.total))+'</strong></div>';
  }
  async function saveSale(e){
    e.preventDefault();if(!isAdmin())return;
    const box=byId('invSaleError');box.classList.add('hidden');
    const fail=msg=>{box.textContent=msg;box.classList.remove('hidden');};
    // Das Speichern ist unabhängig von der PDF-Ausgabe. Die PDF-Funktion wird
    // nach erfolgreicher Buchung auf der tatsächlichen jsPDF-Instanz geprüft.
    // jsPDF-AutoTable erweitert das Dokument, nicht jsPDF.prototype.
    const items=state.saleDraft.map(x=>({...x}));
    if(!items.length)return fail('Keine Verkaufspositionen vorhanden.');
    if(items.some(x=>x.quantity===null||x.quantity<=0||x.quantity!==Math.round(x.quantity*1000)/1000||
      x.unit_price===null||x.unit_price<0||x.unit_price!==Math.round(x.unit_price*100)/100))
      return fail('Bitte Mengen und Preise prüfen (maximal drei bzw. zwei Dezimalstellen).');
    if(items.some(x=>{const original=state.items.find(i=>i.id===x.id);return !original||x.quantity>Number(original.quantity);}))
      return fail('Eine Menge überschreitet den verfügbaren Bestand.');
    const a=saleAmounts();
    if(!Number.isFinite(a.discount)||a.discount<0||a.discount>a.subtotal)return fail('Gesamtrabatt ungültig.');
    if(byId('invSaleDiscountType').value==='percent'&&num(byId('invSaleDiscount').value)>100)return fail('Maximal 100 % Rabatt.');
    if(a.rate===null)return fail('Bitte die MWST-Behandlung wählen.');
    const quote=byId('invSaleDocumentType').value==='quote';
    const args={
      p_lines:items.map(x=>({id:x.id,quantity:x.quantity,unit_price:x.unit_price,note:x.note||''})),
      p_buyer_owner:byId('invSaleBuyerOwner').value||null,
      p_buyer_name:byId('invSaleBuyerName').value.trim(),
      p_buyer_address:byId('invSaleBuyerAddress').value.trim(),
      p_seller_address:byId('invSaleSellerAddress').value.trim(),
      p_discount_amount:a.discount,p_vat_rate:a.rate,
      p_payment_days:Number(byId('invSalePaymentDays').value),
      p_payment_details:byId('invSalePaymentDetails').value.trim()||null,
      p_buyer_reference:byId('invSaleBuyerReference').value.trim()||null,
      p_general_note:byId('invSaleGeneralNote').value.trim()||null
    };
    if(quote){
      args.p_quote_id=byId('invQuoteEditId').value||null;
      args.p_quote_date=byId('invSaleInvoiceDate').value;
      args.p_valid_until=byId('invQuoteValidUntil').value;
      if(!args.p_valid_until||args.p_valid_until<args.p_quote_date)return fail('Bitte eine gültige Angebotsfrist festlegen.');
    }else args.p_invoice_date=byId('invSaleInvoiceDate').value;
    const button=byId('invSaleSave');button.disabled=true;
    let booked=null;
    try{
      const {data,error}=await db.rpc(quote?'inventory_save_quote':'inventory_create_sale',args);
      if(error)throw error;
      booked=data;
      closeDialog('invSaleDialog');state.selected.clear();state.saleDraft=[];
      await refresh();
      const no=quote?data.quote_no:data.invoice_no;
      message(quote
        ?'Angebot '+no+' '+(data.updated?'aktualisiert':'erstellt')+'. Es wurde kein Bestand abgebucht. PDF ist im Archiv verfügbar.'
        :'Verkauf '+no+' gebucht: '+data.count+' Position(en) ausgebucht, Betrag '+chf(data.total)+'. Rechnung im Archiv verfügbar.','success');
      setTab('sales');
      try{quote?quotePdf(data.id):invoicePdf(data.id);}catch(pdfError){
        message((quote?'Angebot ':'Verkauf ')+no+' ist gespeichert. PDF-Download fehlgeschlagen: '+(pdfError.message||pdfError)+'. Bitte im Archiv erneut herunterladen.','error');
      }
    }catch(err){
      if(booked)message((quote?'Angebot ':'Verkauf ')+(quote?booked.quote_no:booked.invoice_no)+' wurde bereits gespeichert. Aktualisierung der Ansicht fehlgeschlagen: '+(err?.message||err)+'. Bitte die Seite neu laden, nicht nochmals speichern.','error');
      else fail(err?.message||String(err));
    }finally{button.disabled=false;}
  }


  function prepareQuoteConversion(id){
    if(!isAdmin())return;
    const q=state.quotes.find(x=>x.id===id);
    if(!q||q.status!=='open')return message('Das Angebot ist nicht offen.','error');
    const lines=state.quoteLines.filter(x=>x.quote_id===id);
    if(!lines.length)return message('Das Angebot enthält keine Positionen.','error');
    const issues=lines.filter(l=>{
      const i=state.items.find(x=>x.id===l.item_id);
      return !i||Number(i.quantity)<Number(l.quantity)||i.owner_id!==q.seller_owner_id;
    });
    byId('invConvertQuoteForm').reset();
    byId('invConvertQuoteId').value=id;
    byId('invConvertInvoiceDate').value=new Date().toLocaleDateString('sv-SE');
    byId('invConvertQuoteSummary').textContent=q.quote_no+' · '+q.buyer_name+' · '+lines.length
      +' Position(en) · '+chf(q.total)+'. '+(issues.length
      ?'Achtung: Bestand oder Eigentümer abweichend bei '+issues.map(x=>x.item_name).join(', ')+'. Eine Umwandlung ist erst nach Bereinigung möglich.'
      :'Der Bestand ist gemäss aktueller Ansicht ausreichend; bei der Buchung wird er erneut geprüft.');
    byId('invConvertQuoteError').classList.toggle('hidden',issues.length===0);
    byId('invConvertQuoteError').textContent=issues.length?'Bitte Positionen prüfen und Angebot gegebenenfalls bearbeiten.':'';
    byId('invConvertQuoteSubmit').disabled=issues.length>0;
    openDialog('invConvertQuoteDialog');
  }
  async function convertQuote(e){
    e.preventDefault();if(!isAdmin())return;
    const id=byId('invConvertQuoteId').value,button=byId('invConvertQuoteSubmit');
    const box=byId('invConvertQuoteError');box.classList.add('hidden');
    button.disabled=true;let booked=null;
    try{
      const {data,error}=await db.rpc('inventory_convert_quote',{
        p_quote_id:id,p_invoice_date:byId('invConvertInvoiceDate').value
      });
      if(error)throw error;
      booked=data;
      closeDialog('invConvertQuoteDialog');
      await refresh();
      message('Angebot '+data.quote_no+' in Rechnung '+data.invoice_no+' umgewandelt. '
        +data.count+' Materialposition(en) jetzt ausgebucht.','success');
      setTab('sales');
      try{invoicePdf(data.invoice_id);}catch(pdfError){
        message('Rechnung '+data.invoice_no+' wurde gebucht. PDF nicht heruntergeladen: '+(pdfError.message||pdfError)+'. Über das Archiv erneut abrufen.','error');
      }
    }catch(err){
      if(booked)message('Rechnung '+booked.invoice_no+' ist bereits gebucht. Anzeige nicht aktualisiert: '+(err?.message||err)+'. Bitte neu laden, nicht nochmals umwandeln.','error');
      else{box.textContent=err?.message||String(err);box.classList.remove('hidden');}
    }finally{button.disabled=false;}
  }
  function invoicePdf(id){
    const sale=state.sales.find(x=>x.id===id);
    if(!sale)throw new Error('Verkaufsrechnung nicht gefunden. Bitte Ansicht aktualisieren.');
    const lines=state.saleLines.filter(x=>x.sale_id===id).sort((a,b)=>a.position-b.position);
    if(!lines.length)throw new Error('Zu dieser Rechnung fehlen die Artikelpositionen.');
    if(!window.jspdf?.jsPDF)throw new Error('PDF-Bibliothek fehlt.');
    const pdf=new window.jspdf.jsPDF({format:'a4',unit:'mm'});
    if(typeof pdf.autoTable!=='function')throw new Error('PDF-Tabellenbibliothek fehlt.');
    const fmtDate=value=>{const parts=String(value||'').split('-');return parts.length===3?parts.reverse().join('.'):String(value||'');};
    const due=new Date(sale.invoice_date+'T12:00:00');
    due.setDate(due.getDate()+Number(sale.payment_days||0));
    pdf.setTextColor(21,76,106);pdf.setFont('helvetica','bold');pdf.setFontSize(19);
    pdf.text(sale.status==='cancelled'?'RECHNUNG – STORNIERT':'RECHNUNG',14,18);
    pdf.setFont('helvetica','normal');pdf.setFontSize(10);pdf.setTextColor(55,67,75);
    pdf.text('Nr. '+sale.invoice_no,14,26);
    pdf.text('Datum '+fmtDate(sale.invoice_date),14,32);
    const sourceQuote=state.quotes.find(q=>q.sale_id===id);
    if(sourceQuote)pdf.text('Bezug: Angebot '+sourceQuote.quote_no,14,38);
    pdf.setFont('helvetica','bold');pdf.text('Verkäufer',14,47);
    pdf.text('Rechnung an',111,47);
    pdf.setFont('helvetica','normal');pdf.setFontSize(9);
    pdf.text(pdf.splitTextToSize(sale.seller_name+'\n'+sale.seller_address,87),14,53);
    pdf.text(pdf.splitTextToSize(sale.buyer_name+'\n'+sale.buyer_address,85),111,53);
    if(sale.buyer_reference)pdf.text('Referenz: '+String(sale.buyer_reference).slice(0,85),14,84);
    const rows=lines.map(l=>[
      String(l.position),
      l.item_name+(l.description?'\n'+l.description:'')+(l.article_note?'\nNotiz: '+l.article_note:''),
      qtyFmt(l.quantity)+' '+l.unit,chf(l.sale_unit_price),chf(l.line_total)
    ]);
    if(Number(sale.discount_amount)>0)rows.push(['','Gesamtrabatt','','','– '+chf(sale.discount_amount)]);
    pdf.autoTable({
      startY:91,head:[['Pos.','Material / Bemerkungen','Menge','Einzelpreis','Betrag']],
      body:rows,theme:'striped',margin:{left:14,right:14,bottom:26},
      styles:{font:'helvetica',fontSize:8,cellPadding:2,overflow:'linebreak'},
      headStyles:{fillColor:[25,112,145],textColor:255},
      columnStyles:{0:{cellWidth:10},1:{cellWidth:85},2:{cellWidth:22,halign:'right'},3:{cellWidth:32,halign:'right'},4:{cellWidth:33,halign:'right'}},
      didDrawPage(data){pdf.setFontSize(8);pdf.setTextColor(110);pdf.text(sale.invoice_no+'  |  Seite '+data.pageNumber,196,286,{align:'right'});}
    });
    let y=pdf.lastAutoTable.finalY+10;
    const required=Number(sale.vat_rate)>0?62:55;
    if(y+required>268){pdf.addPage();y=22;}
    pdf.setFontSize(10);pdf.setTextColor(55);
    pdf.text('Zwischensumme',125,y);pdf.text(chf(sale.subtotal),196,y,{align:'right'});y+=7;
    pdf.text('Rabatt',125,y);pdf.text('– '+chf(sale.discount_amount),196,y,{align:'right'});y+=7;
    if(Number(sale.vat_rate)>0){
      pdf.text('MWST '+qtyFmt(sale.vat_rate)+' %',125,y);pdf.text(chf(sale.vat_amount),196,y,{align:'right'});y+=7;
    }else{
      pdf.setFontSize(8);pdf.text('Keine MWST ausgewiesen',125,y);pdf.setFontSize(10);y+=7;
    }
    pdf.setFont('helvetica','bold');pdf.text('TOTAL CHF',125,y);pdf.text(chf(sale.total),196,y,{align:'right'});y+=13;
    pdf.setFont('helvetica','normal');pdf.setFontSize(9);
    if(sale.status==='cancelled'){
      pdf.setFont('helvetica','bold');pdf.text('STORNIERT – diese Rechnung ist nicht mehr zur Zahlung fällig.',14,y);
      pdf.setFont('helvetica','normal');y+=7;
      const reason=pdf.splitTextToSize('Stornogrund: '+(sale.cancellation_reason||'–'),175);
      if(y+reason.length*4>278){pdf.addPage();y=22;}
      pdf.text(reason,14,y);y+=reason.length*4+4;
    }else{
      pdf.text('Zahlbar bis: '+due.toLocaleDateString('de-CH')+' ('+sale.payment_days+' Tage)',14,y);y+=7;
    }
    if(sale.payment_details){
      const p=pdf.splitTextToSize(sale.payment_details,175);
      if(y+p.length*4>278){pdf.addPage();y=22;}
      pdf.text(p,14,y);y+=p.length*4+5;
    }
    if(sale.general_note){
      const p=pdf.splitTextToSize(sale.general_note,175);
      if(y+p.length*4>278){pdf.addPage();y=22;}
      pdf.text(p,14,y);
    }
    pdf.save('BSW_Verkaufsrechnung_'+sale.invoice_no+'.pdf');
  }


  function cancellationPdf(id){
    const sale=state.sales.find(x=>x.id===id);
    if(!sale||sale.status!=='cancelled')throw new Error('Ein Stornobeleg ist erst nach erfolgreicher Stornierung verfügbar.');
    const lines=state.saleLines.filter(x=>x.sale_id===id).sort((a,b)=>a.position-b.position);
    if(!lines.length)throw new Error('Rechnungspositionen für den Stornobeleg fehlen.');
    if(!window.jspdf?.jsPDF)throw new Error('PDF-Bibliothek nicht geladen.');
    const pdf=new window.jspdf.jsPDF({format:'a4',unit:'mm'});
    if(typeof pdf.autoTable!=='function')throw new Error('PDF-Tabellenbibliothek nicht geladen.');
    const when=d=>d?new Date(d).toLocaleDateString('de-CH'):'–';
    const fmt=value=>chf(-Number(value));
    pdf.setFont('helvetica','bold');pdf.setTextColor(24,80,107);pdf.setFontSize(19);
    pdf.text('STORNOBELEG',14,18);
    pdf.setFont('helvetica','normal');pdf.setFontSize(10);pdf.setTextColor(55,67,75);
    pdf.text('Storno zu Rechnung '+sale.invoice_no,14,27);
    pdf.text('Ursprüngliches Rechnungsdatum: '+when(sale.invoice_date+'T12:00:00'),14,33);
    pdf.text('Storniert am: '+when(sale.cancelled_at),14,39);
    pdf.setFont('helvetica','bold');pdf.text('Verkäufer',14,51);pdf.text('Rechnungsempfänger',111,51);
    pdf.setFont('helvetica','normal');pdf.setFontSize(9);
    pdf.text(pdf.splitTextToSize(sale.seller_name+'\n'+sale.seller_address,86),14,57);
    pdf.text(pdf.splitTextToSize(sale.buyer_name+'\n'+sale.buyer_address,86),111,57);
    pdf.autoTable({
      startY:91,
      head:[['Pos.','Stornierte Materialposition','Menge','Einzelpreis','Betrag']],
      body:lines.map(l=>[String(l.position),l.item_name+(l.article_note?'\nNotiz: '+l.article_note:''),
        qtyFmt(l.quantity)+' '+l.unit,chf(l.sale_unit_price),fmt(l.line_total)]),
      theme:'striped',margin:{left:14,right:14,bottom:25},
      styles:{font:'helvetica',fontSize:8,cellPadding:2,overflow:'linebreak'},
      headStyles:{fillColor:[25,112,145],textColor:255},
      columnStyles:{0:{cellWidth:10},1:{cellWidth:85},2:{cellWidth:22,halign:'right'},
        3:{cellWidth:32,halign:'right'},4:{cellWidth:33,halign:'right'}},
      didDrawPage(data){pdf.setFontSize(8);pdf.setTextColor(110);pdf.text('Storno '+sale.invoice_no+' · Seite '+data.pageNumber,196,286,{align:'right'});}
    });
    let y=pdf.lastAutoTable.finalY+10;
    if(y+64>269){pdf.addPage();y=22;}
    pdf.setFontSize(10);pdf.setTextColor(55);
    pdf.text('Warenwert Storno',121,y);pdf.text(fmt(sale.subtotal),196,y,{align:'right'});y+=7;
    pdf.text('Rabattkorrektur',121,y);pdf.text(chf(sale.discount_amount),196,y,{align:'right'});y+=7;
    if(Number(sale.vat_rate)>0){pdf.text('MWST Storno ('+qtyFmt(sale.vat_rate)+' %)',121,y);
      pdf.text(fmt(sale.vat_amount),196,y,{align:'right'});y+=7;}
    pdf.setFont('helvetica','bold');pdf.text('STORNO TOTAL CHF',121,y);pdf.text(fmt(sale.total),196,y,{align:'right'});y+=12;
    pdf.setFont('helvetica','normal');pdf.setFontSize(9);
    const reason=pdf.splitTextToSize('Begründung: '+(sale.cancellation_reason||'–'),178);
    if(y+reason.length*4>275){pdf.addPage();y=22;}
    pdf.text(reason,14,y);y+=reason.length*4+6;
    if(y+9>275){pdf.addPage();y=22;}
    pdf.setFontSize(8);
    pdf.text('Die Inventarausbuchung der ursprünglichen Rechnung wurde rückgängig gemacht.',14,y);
    pdf.save('BSW_Storno_'+sale.invoice_no+'.pdf');
  }
  function quotePdf(id){
    const sale=state.quotes.find(x=>x.id===id);
    if(!sale)throw new Error('Angebot nicht gefunden. Bitte Ansicht aktualisieren.');
    const lines=state.quoteLines.filter(x=>x.quote_id===id).sort((a,b)=>a.position-b.position);
    if(!lines.length)throw new Error('Zu diesem Angebot fehlen die Artikelpositionen.');
    if(!window.jspdf?.jsPDF)throw new Error('PDF-Bibliothek fehlt.');
    const pdf=new window.jspdf.jsPDF({format:'a4',unit:'mm'});
    if(typeof pdf.autoTable!=='function')throw new Error('PDF-Tabellenbibliothek fehlt.');
    const fmtDate=value=>{const parts=String(value||'').split('-');return parts.length===3?parts.reverse().join('.'):String(value||'');};
    const due=new Date(sale.quote_date+'T12:00:00');
    due.setDate(due.getDate()+Number(sale.payment_days||0));
    pdf.setTextColor(21,76,106);pdf.setFont('helvetica','bold');pdf.setFontSize(19);
    pdf.text('ANGEBOT',14,18);
    pdf.setFont('helvetica','normal');pdf.setFontSize(10);pdf.setTextColor(55,67,75);
    pdf.text('Nr. '+sale.quote_no,14,26);
    pdf.text('Datum '+fmtDate(sale.quote_date),14,32);
    pdf.setFont('helvetica','bold');pdf.text('Verkäufer',14,47);
    pdf.text('Angebot an',111,47);
    pdf.setFont('helvetica','normal');pdf.setFontSize(9);
    pdf.text(pdf.splitTextToSize(sale.seller_name+'\n'+sale.seller_address,87),14,53);
    pdf.text(pdf.splitTextToSize(sale.buyer_name+'\n'+sale.buyer_address,85),111,53);
    if(sale.buyer_reference)pdf.text('Referenz: '+String(sale.buyer_reference).slice(0,85),14,84);
    const rows=lines.map(l=>[
      String(l.position),
      l.item_name+(l.description?'\n'+l.description:'')+(l.article_note?'\nNotiz: '+l.article_note:''),
      qtyFmt(l.quantity)+' '+l.unit,chf(l.sale_unit_price),chf(l.line_total)
    ]);
    if(Number(sale.discount_amount)>0)rows.push(['','Gesamtrabatt','','','– '+chf(sale.discount_amount)]);
    pdf.autoTable({
      startY:91,head:[['Pos.','Material / Bemerkungen','Menge','Einzelpreis','Betrag']],
      body:rows,theme:'striped',margin:{left:14,right:14,bottom:26},
      styles:{font:'helvetica',fontSize:8,cellPadding:2,overflow:'linebreak'},
      headStyles:{fillColor:[25,112,145],textColor:255},
      columnStyles:{0:{cellWidth:10},1:{cellWidth:85},2:{cellWidth:22,halign:'right'},3:{cellWidth:32,halign:'right'},4:{cellWidth:33,halign:'right'}},
      didDrawPage(data){pdf.setFontSize(8);pdf.setTextColor(110);pdf.text(sale.quote_no+'  |  Seite '+data.pageNumber,196,286,{align:'right'});}
    });
    let y=pdf.lastAutoTable.finalY+10;
    const required=Number(sale.vat_rate)>0?62:55;
    if(y+required>268){pdf.addPage();y=22;}
    pdf.setFontSize(10);pdf.setTextColor(55);
    pdf.text('Zwischensumme',125,y);pdf.text(chf(sale.subtotal),196,y,{align:'right'});y+=7;
    pdf.text('Rabatt',125,y);pdf.text('– '+chf(sale.discount_amount),196,y,{align:'right'});y+=7;
    if(Number(sale.vat_rate)>0){
      pdf.text('MWST '+qtyFmt(sale.vat_rate)+' %',125,y);pdf.text(chf(sale.vat_amount),196,y,{align:'right'});y+=7;
    }else{
      pdf.setFontSize(8);pdf.text('Keine MWST ausgewiesen',125,y);pdf.setFontSize(10);y+=7;
    }
    pdf.setFont('helvetica','bold');pdf.text('TOTAL CHF',125,y);pdf.text(chf(sale.total),196,y,{align:'right'});y+=13;
    pdf.setFont('helvetica','normal');pdf.setFontSize(9);
    pdf.text('Angebot gültig bis: '+fmtDate(sale.valid_until),14,y);y+=6;
    pdf.setFontSize(8);pdf.text('Dieses Angebot reserviert keinen Materialbestand.',14,y);pdf.setFontSize(9);y+=7;
    if(sale.payment_details){
      const p=pdf.splitTextToSize(sale.payment_details,175);
      if(y+p.length*4>278){pdf.addPage();y=22;}
      pdf.text(p,14,y);y+=p.length*4+5;
    }
    if(sale.general_note){
      const p=pdf.splitTextToSize(sale.general_note,175);
      if(y+p.length*4>278){pdf.addPage();y=22;}
      pdf.text(p,14,y);
    }
    pdf.save('BSW_Angebot_'+sale.quote_no+'.pdf');
  }
  function tabular(rows,head,label){
    const js=window.jspdf;
    if(!js?.jsPDF)throw new Error('Die PDF-Bibliothek ist nicht verfügbar. Bitte Seite neu laden und Internetverbindung prüfen.');
    const pdf=new js.jsPDF({orientation:'landscape',unit:'mm',format:'a4'});
    if(typeof pdf.autoTable!=='function')throw new Error('Die PDF-Tabellenbibliothek ist nicht verfügbar.');
    const now=new Date().toLocaleString('de-CH');
    const footer=data=>{
      const page=data.pageNumber;
      pdf.setFont('helvetica','normal');pdf.setFontSize(8);pdf.setTextColor(105);
      pdf.text('GVöS BSW · '+now+' · Seite '+page,14,202);
    };
    function report(title,headers,body,extra={},newPage=false){
      if(newPage)pdf.addPage();
      pdf.setTextColor(27,58,75);pdf.setFont('helvetica','bold');pdf.setFontSize(15);
      pdf.text(String(title).slice(0,120),14,15);
      pdf.setFont('helvetica','normal');pdf.setFontSize(9);pdf.setTextColor(80);
      pdf.text('Inventarverwaltung · Stand '+now,14,21);
      pdf.autoTable({head:[headers],body,theme:'striped',startY:26,margin:{left:14,right:14,top:26,bottom:16},
        styles:{font:'helvetica',fontSize:8,cellPadding:1.9,overflow:'linebreak'},
        headStyles:{fillColor:[31,134,168],textColor:255,fontStyle:'bold'},
        alternateRowStyles:{fillColor:[243,248,250]},
        columnStyles:extra, didDrawPage:footer
      });
    }
    return {pdf,report};
  }
  function detailsRows(items){
    return items.map(x=>[x.name+(x.description?' – '+x.description:''),siteName(x.site_id),
      x.storage_location||'–',x.shelf||'–',x.module||'–',ownerName(x.owner_id),
      qtyFmt(x.quantity)+' '+(x.unit||''),chf(x.unit_value),chf(lineValue(x)),
      x.value_status==='needs_review'?'Prüfen':x.rental_product_id?'Miete: '+productName(x.rental_product_id):'']);
  }
  function reportDetail(mode,items,title){
    const val=items.reduce((a,x)=>a+lineValue(x),0);
    const {pdf,report}=tabular(null,null);
    report(title+' · '+qtyFmt(items.length)+' Positionen · '+chf(val),
      ['Material / Beschreibung','Standort','Lagerort','Regal / Fach','Modul','Eigentümer','Menge','Stückwert','Wert','Status / Miete'],detailsRows(items),{0:{cellWidth:58},1:{cellWidth:24},2:{cellWidth:24},3:{cellWidth:24},4:{cellWidth:26},5:{cellWidth:28},6:{cellWidth:20},7:{cellWidth:18},8:{cellWidth:18},9:{cellWidth:22}});
    pdf.save('BSW_Inventar_'+mode+'_'+new Date().toISOString().slice(0,10)+'.pdf');
  }
  function reportSummary(mode,groups,title){
    const {pdf,report}=tabular(null,null);
    const total=groups.reduce((sum,g)=>sum+g.total,0);
    report(title+' · '+chf(total),['Bezeichnung','Materialpositionen','Stück / Einheiten (gemischt)','Inventarwert'],
      groups.map(g=>[g.name,qtyFmt(g.lines.length),qtyFmt(g.qty),chf(g.total)]));
    pdf.save('BSW_Inventar_'+mode+'_'+new Date().toISOString().slice(0,10)+'.pdf');
  }
  function reportGroups(mode,groups,title){
    const {pdf,report}=tabular(null,null);
    groups.forEach((g,i)=>{
      report(title+': '+g.name+' · '+chf(g.total),
        ['Material / Beschreibung','Standort','Lagerort','Regal / Fach','Modul','Eigentümer','Menge','Stückwert','Wert','Status / Miete'],
        detailsRows(g.lines),{0:{cellWidth:58},1:{cellWidth:24},2:{cellWidth:24},3:{cellWidth:24},4:{cellWidth:26},5:{cellWidth:28},6:{cellWidth:20},7:{cellWidth:18},8:{cellWidth:18},9:{cellWidth:22}},i>0);
    });
    pdf.save('BSW_Inventar_'+mode+'_'+new Date().toISOString().slice(0,10)+'.pdf');
  }
  function reportEvents(){
    const {pdf,report}=tabular(null,null);
    report('Bewegungsjournal · '+state.events.length+' Vorgänge',
      ['Datum','Art','Material','Menge','Wert','Vorher','Nachher','Bemerkung / Vorgang'],
      state.events.map(e=>[
        new Date(e.created_at).toLocaleString('de-CH'),eventType(e.action),e.item_name,qtyFmt(e.quantity),
        chf(Number(e.quantity)*Number(e.unit_value)),
        ownerName(e.from_owner_id)+' / '+siteName(e.from_site_id),
        e.action==='deletion'?'Entfernt':e.action==='sale'?'Verkauft / aus Inventar ausgebucht':e.action==='sale_cancellation'?'Wieder eingebucht: '+ownerName(e.to_owner_id)+' / '+siteName(e.to_site_id):ownerName(e.to_owner_id)+' / '+siteName(e.to_site_id),
        (e.note||'')+' ['+String(e.batch_id).slice(0,8)+']'
      ]),{2:{cellWidth:48},5:{cellWidth:42},6:{cellWidth:42},7:{cellWidth:45}});
    pdf.save('BSW_Inventar_Bewegungsjournal_'+new Date().toISOString().slice(0,10)+'.pdf');
  }
  function exportPdf(mode=byId('invPdfMode').value,params={}){
    try{
      if(mode==='events')return reportEvents();
      if(mode==='owners')return reportSummary(mode,grouped('owner'),'Inventarwerte pro Eigentümer');
      if(mode==='sites')return reportSummary(mode,grouped('site'),'Inventarwerte pro Standort');
      if(mode==='categories')return reportSummary(mode,grouped('category'),'Inventarwerte pro Kategorie');
      if(mode==='owner-details')return reportGroups(mode,grouped('owner'),'Eigentümer');
      if(mode==='site-details')return reportGroups(mode,grouped('site'),'Standort');
      let items=mode==='all'?state.items:mode==='rental'?state.items.filter(x=>x.rental_product_id):mode==='review'?state.items.filter(x=>x.value_status==='needs_review'):filteredItems();
      if(params.owner)items=state.items.filter(x=>x.owner_id===params.owner);
      if(params.site)items=state.items.filter(x=>params.site==='__unassigned__'?!x.site_id:x.site_id===params.site);
      items=[...items].sort((a,b)=>sortName(a.name,b.name));
      const title=params.owner?'Eigentümer: '+ownerName(params.owner):params.site?'Standort: '+siteName(params.site):
        ({all:'Gesamtinventar',current:'Gefilterte Inventarliste',rental:'Inventar mit Mietobjekt-Verknüpfung',review:'Wertprüfung'})[mode]||'Inventar';
      return reportDetail(mode,items,title);
    }catch(err){notifyError(err);}
  }
  function csvCell(value){const text=String(value??'');const safe=/^[=+\-@]/.test(text)?"'"+text:text;return '"'+safe.replace(/"/g,'""')+'"';}
  function exportCsv(){
    const rows=[['Material','Beschreibung','Kategorie','Modul','Eigentümer','Standort','Lagerort','Regal','Anzahl','Einheit','Wert pro Stück CHF','Gesamtwert CHF','Mietobjekt','Wertstatus','Quelle']];
    filteredItems().forEach(x=>rows.push([x.name,x.description,x.category,x.module,ownerName(x.owner_id),siteName(x.site_id),x.storage_location,x.shelf,
      x.quantity,x.unit,x.unit_value,lineValue(x),productName(x.rental_product_id),x.value_status,(x.source_sheet||'')+' '+(x.source_row||'')]));
    const csv='\ufeff'+rows.map(row=>row.map(csvCell).join(';')).join('\r\n');
    const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download='BSW_Inventar_'+new Date().toISOString().slice(0,10)+'.csv';
    a.click();URL.revokeObjectURL(url);
  }
  function workbookDate(value){
    if(value instanceof Date&&!Number.isNaN(value.getTime()))return value.toISOString().slice(0,10);
    if(typeof value==='number'&&value>25000&&value<80000){
      const date=new Date(Date.UTC(1899,11,30)+value*86400000);return date.toISOString().slice(0,10);
    }
    return null;
  }
  function parseWorkbook(file,book){
    const candidates=[],issues=[],sheetTotals=[],revision=(file.name.match(/\d{2}[._-]\d{2}[._-]\d{4}/)||[])[0]||file.name.replace(/\s*\(\d+\)(?=\.)/,'').toLowerCase();
    for(const sheetName of book.SheetNames){
      if(norm(sheetName).includes('gesamtwert inventar'))continue;
      const sheet=book.Sheets[sheetName];
      const lastRow=Math.min((XLSX.utils.decode_range(sheet['!ref']||'A1:O1').e.r+1),5000);
      const rows=XLSX.utils.sheet_to_json(sheet,{header:1,raw:true,defval:null,blankrows:true,range:'A1:O'+lastRow});
      const header=rows.findIndex((r,i)=>i<15&&norm(r?.[0])==='name'&&norm(r?.[1]).includes('beschreibung'));
      if(header<0){issues.push(sheetName+': keine Materialspalten erkannt – Blatt übersprungen');continue;}
      let count=0;
      for(let i=header+1;i<rows.length;i++){
        const r=rows[i]||[],name=safeName(r[0]);
        if(!name||/^(summe|total|material|name|zwischen(?:total|summe)|inventarwert)$/i.test(name))continue;
        const baseQty=num(r[7]),setQty=num(r[8]),totalQty=num(r[9]);
        const quantity=totalQty!==null&&totalQty>=0?totalQty:baseQty!==null&&baseQty>=0?baseQty*(setQty&&setQty>0?setQty:1):null;
        const storedTotal=num(r[4]),unitFromExcel=num(r[3]);
        if(quantity===null&&storedTotal===null&&unitFromExcel===null)continue;
        if(quantity===null||quantity<0){issues.push(sheetName+' / Zeile '+(i+1)+': Menge nicht bestimmbar');continue;}
        const unitValue=quantity>0&&storedTotal!==null?storedTotal/quantity:(unitFromExcel??0);
        let status='confirmed';
        if(unitFromExcel===null&&storedTotal!==null)status='calculated';
        if((unitFromExcel===null&&storedTotal===null)||(unitFromExcel!==null&&storedTotal!==null&&Math.abs(unitFromExcel*quantity-storedTotal)>0.1)||(quantity===0&&storedTotal!==null&&storedTotal!==0)||(unitValue<0))status='needs_review';
        if(unitValue<0){issues.push(sheetName+' / Zeile '+(i+1)+': negativer Wert – übersprungen');continue;}
        if(status==='needs_review')issues.push(sheetName+' / Zeile '+(i+1)+' · '+name+': Wert prüfen');
        const item={
          name,description:safeName(r[1])||null,category:safeName(r[5])||null,module:safeName(r[6])||null,
          quantity:Math.round(quantity*1000)/1000,unit:'Stk.',unit_value:Math.round(unitValue*100)/100,
          value_status:status,source_total_value:storedTotal===null?null:Math.round(storedTotal*100)/100,
          storage_location:safeName(r[10])||null,assortment:safeName(r[11])||null,shelf:safeName(r[12])||null,
          supplier:safeName(r[13])||null,supplier_contact:safeName(r[14])||null,
          counted_on:workbookDate(r[2]),source_sheet:sheetName.trim(),source_row:i+1,
          import_key:'BSW|'+revision+'|'+sheetName.trim()+'|'+(i+1)
        };
        candidates.push(item);count++;
      }
      const sheetValue=candidates.filter(x=>x.source_sheet===sheetName.trim()).reduce((sum,x)=>sum+lineValue(x),0);
      sheetTotals.push(sheetName+': '+count+' Positionen · '+chf(sheetValue));
    }
    return {candidates,issues,sheetTotals};
  }
  async function previewImport(){
    if(!isAdmin())return;
    const file=byId('invImportFile').files?.[0];
    if(!file)return message('Bitte zuerst eine Exceldatei auswählen.','error');
    if(file.size>15*1024*1024)return message('Datei ist grösser als 15 MB.','error');
    if(typeof XLSX==='undefined')return message('Excel-Lesebibliothek konnte nicht geladen werden.','error');
    byId('invPreviewImport').disabled=true;
    try{
      const buffer=await file.arrayBuffer();
      const book=XLSX.read(buffer,{type:'array',cellDates:false});
      const plan=parseWorkbook(file,book),existingKeys=new Set(state.items.map(x=>x.import_key).filter(Boolean));
      const seen=new Set(),pending=[];
      let duplicates=0;
      for(const row of plan.candidates){
        if(seen.has(row.import_key)||existingKeys.has(row.import_key)){duplicates++;continue;}
        seen.add(row.import_key);pending.push(row);
      }
      state.plan={...plan,pending,duplicates,fileName:file.name};
      byId('invCommitImport').disabled=pending.length===0;
      byId('invImportInfo').classList.remove('hidden');
      const previewValue=plan.candidates.reduce((sum,x)=>sum+lineValue(x),0);
      byId('invImportInfo').innerHTML='<strong>'+qtyFmt(plan.candidates.length)+' Materialpositionen erkannt</strong>, '+qtyFmt(pending.length)+' neu, '+qtyFmt(duplicates)+' bereits vorhanden. '+qtyFmt(plan.issues.length)+' Hinweise zur Datenqualität. <strong>Berechneter Inventarwert: '+chf(previewValue)+'</strong>. Dieser kann wegen abweichender Preisangaben von der Excel-Zusammenfassung abweichen.';
      byId('invImportIssues').textContent=plan.sheetTotals.join('\n')+'\n\n'+plan.issues.slice(0,80).join('\n')+(plan.issues.length>80?'\n… weitere Hinweise nach Import über Filter «Wert prüfen»':'');
    }catch(err){notifyError(err);}
    finally{byId('invPreviewImport').disabled=false;}
  }
  function mapImportLocation(item){
    const source=item.source_sheet||'';
    const loc=norm(item.storage_location);
    const aliases={
      'inforama':'Inforama Ins','ins':'Inforama Ins','inforama ins':'Inforama Ins',
      'tauffelen':'KP Täuffelen','kp tauffelen':'KP Täuffelen','kp eingangsbereich':'KP Täuffelen',
      'morigen':'ZSA Mörigen','zsa morigen':'ZSA Mörigen',
      'erlach':'ZSA Erlach','zsa erlach':'ZSA Erlach'
    };
    let target=aliases[loc]||null;
    if(source==='Notfalltreffpunkte')return {site_id:null,storage_location:'NTP – '+(item.storage_location||'Ort unbekannt')};
    if(!target){
      const legacy={'Stao Ins':'Inforama Ins','Stao Täuffelen':'KP Täuffelen','Stao Mörigen':'ZSA Mörigen','Stao Erlach':'ZSA Erlach'};
      target=legacy[source]||null;
    }
    if(!target){
      const historical=new Set(state.items.filter(x=>x.source_sheet===source&&x.site_id).map(x=>x.site_id));
      if(historical.size===1){
        const id=[...historical][0];
        target=siteName(id);
      }
    }
    const site=state.sites.find(x=>x.active&&x.name===target);
    if(!site)throw new Error('Standort bei '+item.name+' (Blatt «'+source+'») nicht eindeutig. Bitte den physischen Standort in der Excel-Spalte «Lagerort» angeben.');
    const storage= /^(?:[0-9]+|BE\s*[0-9]+)\s*-/.test(source)?source:
      source==='Fahrzeuge'&&!['Fahrzeuge','Anhänger'].includes(item.category)&&/\bBE\s*([0-9]{4,6})\b/i.test(item.description||'')
        ?'BE '+item.description.match(/\bBE\s*([0-9]{4,6})\b/i)[1]:
      item.storage_location==='KP Eingangsbereich'?item.storage_location:null;
    return {site_id:site.id,storage_location:storage};
  }
  async function commitImport(){
    if(!isAdmin()||!state.plan?.pending?.length)return;
    const owner=byId('invImportOwner').value;
    if(!owner)return message('Bitte einen Eigentümer für den Import auswählen.','error');
    const plan=state.plan;
    byId('invCommitImport').disabled=true;
    try{
      // Excel-Tabellenblätter sind keine Standorte: vier physische Standorte beibehalten.
      const rows=plan.pending.map(x=>({...x,...mapImportLocation(x),owner_id:owner}));
      let done=0;
      for(let p=0;p<rows.length;p+=100){
        const {error}=await db.from('inventory_items').upsert(rows.slice(p,p+100),{onConflict:'import_key',ignoreDuplicates:true});
        if(error)throw error;
        done+=Math.min(100,rows.length-p);
        byId('invImportInfo').textContent='Importiere Materialpositionen … '+done+' / '+rows.length;
      }
      state.plan=null;
      closeDialog('invImportDialog');await refresh();
      message(done+' Inventarpositionen importiert. '+plan.duplicates+' vorhandene übersprungen; '+plan.issues.length+' Prüfhinweise.','success');
    }catch(err){notifyError(err);byId('invCommitImport').disabled=false;}
  }
  function handlers(){
    document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>closeDialog(b.dataset.close)));
    document.querySelectorAll('.inv-tab').forEach(b=>b.addEventListener('click',()=>setTab(b.dataset.tab)));
    setupStorageDropdown();
    ['invSearch','invStorageFilter','invOwnerFilter','invSiteFilter','invShelfFilter','invModuleFilter','invCategoryFilter','invSpecialFilter'].forEach(id=>
      byId(id).addEventListener(['invSearch','invStorageFilter'].includes(id)?'input':'change',()=>{state.page=0;renderItems();setAdminView();}));
    byId('invPrev').addEventListener('click',()=>{state.page--;renderItems();setAdminView();});
    byId('invNext').addEventListener('click',()=>{state.page++;renderItems();setAdminView();});
    byId('invSelectFiltered').addEventListener('click',()=>{filteredItems().forEach(x=>state.selected.add(x.id));renderItems();setAdminView();});
    byId('invClearSelected').addEventListener('click',()=>{state.selected.clear();renderItems();setAdminView();});
    byId('invSelectAll').addEventListener('change',e=>{
      filteredItems().slice(state.page*state.perPage,(state.page+1)*state.perPage).forEach(x=>e.target.checked?state.selected.add(x.id):state.selected.delete(x.id));
      renderItems();setAdminView();
    });
    byId('invItemsBody').addEventListener('change',e=>{
      if(!e.target.dataset.select)return;
      e.target.checked?state.selected.add(e.target.dataset.select):state.selected.delete(e.target.dataset.select);
      byId('invSelectedCount').textContent=state.selected.size;
    byId('invSellSelectedCount').textContent=state.selected.size;
    byId('invModuleSelectedCount').textContent=state.selected.size;
    });
    byId('invItemsBody').addEventListener('click',e=>{
      const del=e.target.closest('[data-delete]')?.dataset.delete;
      if(del){prepareDelete(del);return;}
      const id=e.target.closest('[data-edit]')?.dataset.edit;
      if(id)editItem(id);
    });
    byId('invDeleteForm').addEventListener('submit',saveDelete);
    for(const target of ['invOwnersList','invSitesList'])byId(target).addEventListener('click',e=>{
      const pdf=e.target.closest('[data-group]');
      if(pdf)exportPdf('current',{[pdf.dataset.group==='owner'?'owner':'site']:pdf.dataset.id});
      const filter=e.target.closest('[data-filtergroup]');
      if(filter)applyGroupFilter(filter.dataset.filtergroup,filter.dataset.id);
    });
    byId('invLocationsTab').addEventListener('click',e=>{
      const create=e.target.closest('[data-term-new]');
      if(create){prepareLocationTerm('create',create.dataset.termNew);return;}
      const action=e.target.closest('[data-term-action]');
      if(action){prepareLocationTerm(action.dataset.termAction,action.dataset.termKind,action.dataset.termId);return;}
      const view=e.target.closest('[data-term-view]');
      if(view)filterByTerm(view.dataset.termView,view.dataset.termName);
    });
    byId('invTermForm').addEventListener('submit',e=>saveLocationTerm(e).catch(notifyError));
    byId('invAssignModuleBtn').addEventListener('click',prepareModuleAssignment);
    byId('invModuleAssignForm').addEventListener('submit',e=>assignModuleBatch(e).catch(notifyError));
    byId('invNewItem').addEventListener('click',()=>editItem(''));
    byId('invItemForm').addEventListener('submit',e=>saveItem(e).catch(notifyError));
    byId('invAdjustBtn').addEventListener('click',()=>adjustQty().catch(notifyError));
    byId('invTransferBtn').addEventListener('click',moveSelection);
    byId('invSellBtn').addEventListener('click',()=>prepareSale());
    byId('invSaleForm').addEventListener('submit',e=>saveSale(e).catch(notifyError));
    byId('invSaleDocumentType').addEventListener('change',updateSaleDocumentType);
    byId('invConvertQuoteForm').addEventListener('submit',e=>convertQuote(e).catch(notifyError));
    byId('invQuotesBody').addEventListener('click',e=>{
      const action=e.target.closest('[data-document-action]');
      if(action){prepareDocumentAction(action.dataset.documentAction,action.dataset.docId);return;}
      const pdf=e.target.closest('[data-quote-pdf]')?.dataset.quotePdf;
      if(pdf){try{quotePdf(pdf);}catch(err){notifyError(err);}return;}
      const edit=e.target.closest('[data-quote-edit]')?.dataset.quoteEdit;
      if(edit){prepareSale(edit);return;}
      const convert=e.target.closest('[data-quote-convert]')?.dataset.quoteConvert;
      if(convert)prepareQuoteConversion(convert);
    });
    byId('invSaleBuyerOwner').addEventListener('change',onSaleBuyerSelect);
    for(const id of ['invSaleDiscount','invSaleDiscountType','invSaleVat'])byId(id).addEventListener('input',renderSaleTotals);
    byId('invSaleLines').addEventListener('input',onSaleLineInput);
    byId('invSalesBody').addEventListener('click',e=>{
      const action=e.target.closest('[data-document-action]');
      if(action){prepareDocumentAction(action.dataset.documentAction,action.dataset.docId);return;}
      const cancelPdf=e.target.closest('[data-sale-cancellation-pdf]')?.dataset.saleCancellationPdf;
      if(cancelPdf){try{cancellationPdf(cancelPdf);}catch(err){notifyError(err);}return;}
      const id=e.target.closest('[data-sale-pdf]')?.dataset.salePdf;
      if(id){try{invoicePdf(id);}catch(err){notifyError(err);}}
    });
    byId('invDocumentActionForm').addEventListener('submit',e=>performDocumentAction(e).catch(notifyError));
    byId('invShowArchivedDocuments').addEventListener('change',()=>{renderQuotes();renderSales();});
    byId('invMoveForm').addEventListener('submit',e=>saveMove(e).catch(notifyError));
    byId('invAddOwner').addEventListener('click',()=>addGroup('owner').catch(notifyError));
    byId('invAddSite').addEventListener('click',()=>addGroup('site').catch(notifyError));
    byId('invImportBtn').addEventListener('click',()=>{
      state.plan=null;byId('invImportFile').value='';byId('invImportInfo').classList.add('hidden');
      byId('invImportIssues').textContent='';byId('invCommitImport').disabled=true;
      byId('invImportOwner').value=state.owners.find(x=>x.name==='ZSO BSW')?.id||state.owners[0]?.id||'';
      openDialog('invImportDialog');
    });
    byId('invImportFile').addEventListener('change',()=>{state.plan=null;byId('invCommitImport').disabled=true;});
    byId('invPreviewImport').addEventListener('click',()=>previewImport().catch(notifyError));
    byId('invCommitImport').addEventListener('click',()=>commitImport().catch(notifyError));
    byId('invExportPdf').addEventListener('click',()=>exportPdf());
    byId('invEventsPdf').addEventListener('click',()=>exportPdf('events'));
    byId('invExportCsv').addEventListener('click',exportCsv);
  }
  async function init(){
    const user=await window.GVOSReady;
    if(!user||!['admin','responder'].includes(user.role))return;
    state.user=user;
    byId('invUser').textContent=user.label;
    handlers();
    try{await refresh();if(isAdmin()&&state.items.length===0)message('Die Inventardatenbank ist bereit, aber noch leer. Über «Excel importieren» kannst du die vorhandene Inventarliste einlesen und zuerst kontrollieren.');}catch(err){notifyError(err);}
  }
  init().catch(notifyError);
})();

