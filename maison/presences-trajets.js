"use strict";
/* Maisonnée · Trajets associés aux enfants. Module supplémentaire indépendant
   des règles des présences. Les km restent PROPOSÉS jusqu'à validation. */
const PT = {
  month: today().slice(0,7), child:"", places:null, records:null,
  suggestions:[], marks:[], rules:[], ruleExcluded:[],
  loading:false, syncing:false, monthSynced:"",
  error:"", syncError:"", calculated:null, syncedAt:0,
  selected:new Set(), batch:[], batchTotal:0, view:"pending", settingsHtml:""
};
const ptEsc = s => esc(String(s == null ? "" : s));
const ptFmt = n => Number(n || 0).toLocaleString("fr-FR",{minimumFractionDigits:1,maximumFractionDigits:1});
const ptHome = () => (PT.places || []).find(x=>x.is_home);
const ptKey = r => r.calendar_id+"|"+r.event_id+"|"+r.child_id;
const ptEventIds = ev => ev?.child_ids?.length ? ev.child_ids : [ev.child_id];
const ptIncludesChild = (ev,id) => !id || ptEventIds(ev).includes(id);
const ptMonthBounds = () => {
  const [y,m]=PT.month.split("-").map(Number);
  return [PRC.mFirst(y,m),PRC.mLast(y,m)];
};
const ptMonthText = () => new Date(PT.month+"-15T12:00:00").toLocaleDateString("fr-FR",{month:"long",year:"numeric"});
const ptAuthorized = () => prOn() && !!PR.data && !!sb;
async function ptLoad(force=false) {
  if (!ptAuthorized() || PT.loading || (PT.places && !force)) return;
  PT.loading=true; PT.error="";
  try {
    const q=t=>sb.from(t).select("*").eq("household_id",S.hh.id);
    const [a,b,c,d]=await Promise.all([
      q("child_trip_places"),q("child_trips"),
      q("child_trip_event_marks"),q("child_trip_ignore_rules")
    ]);
    if (a.error || b.error || c.error || d.error) throw new Error((a.error||b.error||c.error||d.error).message);
    PT.places=(a.data||[]).sort((a,b)=>Number(b.is_home)-Number(a.is_home)||a.label.localeCompare(b.label,"fr"));
    PT.records=(b.data||[]).sort((a,b)=>b.day.localeCompare(a.day));
    PT.marks=c.data||[];
    PT.rules=d.data||[];
  } catch(e){PT.error=e.message||"Chargement impossible";}
  finally {PT.loading=false;softRender();}
  if(PT.places && !PT.monthSynced) ptSync();
}
async function ptSync(force=false) {
  if (!ptAuthorized() || PT.syncing || !PT.places) return;
  const key=PT.month, cals=prSet().trip_cals||prSet().cals||[];
  if (!cals.length) {PT.syncError="Choisissez d'abord les agendas Google dans Enfants.";softRender();return;}
  if (!force && PT.monthSynced===key) return;
  PT.syncing=true; PT.syncError="";softRender();
  try {
    if (!(await gEnsure())) throw new Error("Connectez Google Agenda sur cet appareil.");
    const [from,to]=ptMonthBounds();
    const tMin=PRC.dAdd(from,-1)+"T21:00:00Z";
    const tMax=PRC.dAdd(to,1)+"T02:00:00Z";
    const found=[];
    for (const cal of cals) {
      let page="";
      do {
        const fields="items(id,status,summary,location,start,end,recurringEventId),nextPageToken";
        const url="calendars/"+encodeURIComponent(cal)+"/events?singleEvents=true&maxResults=2500&timeZone=Europe%2FParis&timeMin="+encodeURIComponent(tMin)+"&timeMax="+encodeURIComponent(tMax)+"&fields="+encodeURIComponent(fields)+(page?"&pageToken="+encodeURIComponent(page):"");
        const j=await prApi(url);
        found.push(...PRTR.make(j.items||[],cal,PR.data.children,PRC));
        page=j.nextPageToken||"";
      }while(page);
    }
    // Si l'utilisateur a changé de mois pendant la réponse de Google,
    // ignorer entièrement les résultats devenus périmés.
    if(PT.month!==key)return;
    // Les mêmes rendez-vous Google ne comptent qu'une fois, quel que soit l'agenda.
    // Les exclusions ponctuelles sont persistantes, et les motifs exclus sont
    // masqués sans altérer ni l'historique confirmé ni les événements Google.
    const marks=new Set((PT.marks||[]).map(m=>m.child_id+"|"+m.event_fingerprint));
    const rules=new Set((PT.rules||[]).map(r=>r.motif_key));
    const candidates=PRTR.dedupe(found.filter(x=>x.day>=from&&x.day<=to),PT.records||[])
      .filter(x=>!ptEventIds(x).some(id=>marks.has(id+"|"+x.fingerprint)));
    // Si un événement a été confirmé, déplacé ou écarté depuis un autre appareil,
    // ne pas laisser une sélection périmée le comptabiliser.
    const pending=new Set(candidates.filter(x=>!rules.has(PRTR.motifKey(x,PR.data.children))).map(x=>x.key));
    PT.selected=new Set([...PT.selected].filter(x=>pending.has(x)));
    PT.ruleExcluded=candidates.filter(x=>rules.has(PRTR.motifKey(x,PR.data.children)));
    PT.suggestions=candidates.filter(x=>!rules.has(PRTR.motifKey(x,PR.data.children)));
    if(PT.month!==key)return; // Ne pas afficher le résultat d'un ancien mois.
    PT.monthSynced=key;
    PT.syncedAt=Date.now();
  }catch(e){if(PT.month===key)PT.syncError=e.message||"Synchronisation impossible";}
  finally {
    PT.syncing=false;softRender();
    if(PT.month!==key)ptSync(true);
  }
}
// Une mise à jour de Présences ne relisait auparavant que son calendrier.
// Recharger les décisions et kilomètres du foyer puis relire les événements Google,
// même lorsqu'un rendez-vous a été ajouté rétroactivement au mois affiché.
async function ptRefresh(force) {
  if (!ptAuthorized() || PT.loading || PT.syncing) return;
  // Rouvrir l'onglet moins d'une minute après la dernière lecture : rien à relire.
  if (!force && PT.places && PT.syncedAt && PT.monthSynced===PT.month && Date.now()-PT.syncedAt<60000) return;
  await ptLoad(true);
  if (PT.error) return;
  if (PT.places && !PT.syncing) await ptSync(true);
}
// Recalcul immédiat pour les champs iPhone : softRender() attend sinon que
// l'input ou le select perde le focus, laissant temporairement des totaux périmés.
function ptRenderSelectionNow(){
  const position=window.scrollY;
  if(document.activeElement?.matches?.("input, select"))document.activeElement.blur();
  render();
  window.scrollTo(0,position);
}
// La sélection est locale à l'écran et ne confirme aucun kilomètre toute seule.
function ptChangeMonth(month) {
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||PT.month===month)return;
  PT.month=month;PT.monthSynced="";PT.suggestions=[];PT.ruleExcluded=[];
  PT.selected.clear();PT.batch=[];PT.batchTotal=0;
  ptRenderSelectionNow();ptSync(true);
}
function ptSelectedTrips() {
  const visible=PT.suggestions.filter(x=>ptIncludesChild(x,PT.child));
  return ptDisplayedSuggestions(visible).filter(x=>x.event.day<=today());
}
function ptSelectAll() {
  for(const entry of ptSelectedTrips())PT.selected.add(entry.event.key);
  softRender();
}
function ptClearSelection() {
  PT.selected.clear();PT.batch=[];PT.batchTotal=0;softRender();
}
function ptBatchStart() {
  if(PT.batch.length)return;
  const selected=ptSelectedTrips().filter(x=>PT.selected.has(x.event.key));
  if(!selected.length){toast("Cochez au moins un déplacement déjà effectué dans ce mois.");return;}
  PT.batch=selected.map(x=>x.event.key);PT.batchTotal=PT.batch.length;
  ptTripForm(selected[0].event);
}
function ptBatchStop() {
  PT.batch=[];PT.batchTotal=0;closeSheet();softRender();
}
function ptBatchAdvance(consumed) {
  const done=new Set(consumed.map(x=>x.key));
  for(const k of done)PT.selected.delete(k);
  if(!PT.batch.length||!done.has(PT.batch[0]))return;
  PT.batch=PT.batch.filter(k=>!done.has(k));
  while(PT.batch.length&&!PT.suggestions.some(x=>x.key===PT.batch[0]))PT.batch.shift();
  if(PT.batch.length){
    const next=PT.suggestions.find(x=>x.key===PT.batch[0]);
    if(next)ptTripForm(next);
  }else{
    PT.batchTotal=0;
    toast("Sélection mensuelle terminée. Le reste du mois n’a pas été comptabilisé.");
  }
}
function ptOptions(selected,includeOther=true) {
  const saved=(PT.places||[]).map(p=>'<option value="'+ptEsc(p.id)+'"'+(selected===p.id?' selected':'')+'>'+ptEsc(p.label)+'</option>').join("");
  return saved+(includeOther?'<option value="other"'+(selected==="other"?' selected':'')+'>Autre adresse (saisir ci-dessous)</option>':"");
}
function ptPlaceForm(place,draft={}) {
  // Ajouter une destination depuis un rendez-vous ne doit jamais créer
  // involontairement un second domicile.
  const isHome=place?place.is_home:(!draft.tripKey&&!ptHome());
  const homeLocked=!!ptHome() && (!place || !place.is_home);
  const hasCoords=!!(place&&Number.isFinite(place.longitude)&&Number.isFinite(place.latitude));
  const keywords=place?.keywords||draft.keywords||"";
  PT.geoResults=[];
  openSheet(place?"Modifier le lieu":"Ajouter un lieu",'<form data-form="ptPlace">'+
    '<label class="field"><span class="label">Où est ce lieu ?</span>'+
    '<input class="input" name="address" data-pt-geo required maxlength="400" autocomplete="off" autocapitalize="off" enterkeyhint="search" value="'+ptEsc(place?.address||draft.address||"")+'" placeholder="Tapez une commune, une adresse ou un nom de lieu">'+
    '<input type="hidden" name="geo_lon" value="'+(hasCoords?ptEsc(place.longitude):"")+'"><input type="hidden" name="geo_lat" value="'+(hasCoords?ptEsc(place.latitude):"")+'">'+
    '<input type="hidden" name="geo_label" value="'+(hasCoords?ptEsc(place.address):"")+'"></label>'+
    '<div class="pt-geo-status small muted" data-pt-geo-status>'+(hasCoords?'✅ Lieu repéré sur la carte.':'Choisissez une proposition dans la liste pour être sûr du lieu.')+'</div>'+
    '<div class="pt-suggest" data-pt-suggest role="listbox" aria-label="Propositions de lieux"></div>'+
    '<label class="field"><span class="label">Nom affiché</span><input class="input" name="label" required maxlength="90" value="'+ptEsc(place?.label||draft.label||(isHome?"Domicile":""))+'" placeholder="Ex. Flixecourt ou Orthophoniste"></label>'+
    '<p class="muted small">Le nom se remplit tout seul à partir de votre choix ; vous pouvez le changer. La commune seule suffit : les kilomètres seront estimés entre communes.</p>'+
    '<details class="pt-more"'+(keywords||(isHome&&!homeLocked)?' open':'')+'><summary>Options</summary>'+
    '<label class="field"><span class="label">Mots de Google Agenda qui désignent ce lieu</span><input class="input" name="keywords" maxlength="300" value="'+ptEsc(keywords)+'" placeholder="Ex. PP, ping-pong">'+
    '<small class="muted">Si le titre d’un rendez-vous contient l’un de ces mots, ce lieu est proposé automatiquement.</small></label>'+
    (homeLocked?'':'<label class="field"><input type="checkbox" name="is_home" '+(isHome?'checked':'')+'> C’est le domicile (départ par défaut)</label>')+
    '</details>'+
    '<div class="sheet-sticky btns"><button class="btn primary block" type="submit">Enregistrer le lieu</button>'+(place&&!place.is_home?'<button type="button" class="btn danger block" data-act="ptPlaceDelete" data-v="'+ptEsc(place.id)+'">Supprimer ce lieu</button>':'')+'</div></form>',{ptPlace:place?.id||"",ptReturnTrip:draft.tripKey||""});
}
// Propositions de lieux pendant la saisie (service public de complétion de la Géoplateforme, comme la recherche d'adresse).
let ptGeoTimer=0,ptGeoSeq=0;
function ptGeoKind(r){
  if(r.kind==="administratif"||(r.poiType||[]).includes("commune"))return {icon:"🏘️",name:r.names?.[0]||r.city||String(r.fulltext||"").split(",")[0],commune:true};
  if(r.country==="StreetAddress")return {icon:"📍",name:r.street?(r.kind==="housenumber"?String(r.fulltext||"").split(",")[0]:r.street):(r.city||""),commune:false};
  return {icon:"🏢",name:r.names?.[0]||String(r.fulltext||"").split(",")[0],commune:false};
}
async function ptGeoSuggest(input){
  const q=input.value.trim(), box=input.closest("form")?.querySelector("[data-pt-suggest]");
  if(!box)return;
  if(q.length<3){box.innerHTML="";PT.geoResults=[];return;}
  const seq=++ptGeoSeq;
  try{
    const r=await fetch("https://data.geopf.fr/geocodage/completion/?text="+encodeURIComponent(q)+"&type=StreetAddress,PositionOfInterest&maximumResponses=6",{cache:"no-store"});
    if(!r.ok)throw new Error("HTTP "+r.status);
    const j=await r.json();
    if(seq!==ptGeoSeq)return; // une saisie plus récente a pris le relais
    const seen=new Set();
    PT.geoResults=(j.results||[]).filter(x=>Number.isFinite(+x.x)&&Number.isFinite(+x.y)).filter(x=>{
      const key=PRTR.norm(ptGeoKind(x).name)+"|"+(x.zipcode||""); // une seule ligne par nom et code postal
      if(seen.has(key))return false;seen.add(key);return true;}).slice(0,6);
    box.innerHTML=PT.geoResults.length?PT.geoResults.map((x,i)=>{const k=ptGeoKind(x);
      return '<button type="button" class="pt-suggest-item" role="option" data-act="ptGeoPick" data-i="'+i+'"><span aria-hidden="true">'+k.icon+'</span><span><b>'+ptEsc(k.name)+'</b><small>'+ptEsc(x.fulltext||"")+'</small></span></button>';}).join(""):
      '<p class="muted small" style="margin:6px 2px">Aucune proposition : essayez le nom de la commune, puis la rue.</p>';
  }catch(e){if(seq===ptGeoSeq)box.innerHTML='<p class="muted small" style="margin:6px 2px">Propositions indisponibles pour le moment. Vous pouvez quand même saisir le lieu : il sera vérifié à l’enregistrement.</p>';}
}
function ptGeoPick(i){
  const form=document.querySelector('#sheetIn form[data-form="ptPlace"]'),r=(PT.geoResults||[])[i];
  if(!form||!r)return;
  const k=ptGeoKind(r), address=k.commune?(r.names?.[0]||r.city||String(r.fulltext||"").split(",")[0]):String(r.fulltext||"");
  const set=(n,v)=>{const el=form.elements[n];if(el)el.value=v;};
  set("address",address);set("geo_lon",r.x);set("geo_lat",r.y);set("geo_label",address);
  const label=form.elements.label;
  if(label&&(!label.value.trim()||label.dataset.auto==="1")){label.value=k.name.slice(0,90);label.dataset.auto="1";}
  const st=form.querySelector("[data-pt-geo-status]");if(st)st.textContent="✅ Lieu repéré : "+(r.fulltext||address);
  const box=form.querySelector("[data-pt-suggest]");if(box)box.innerHTML="";
  PT.geoResults=[];
}
// Google Agenda peut fournir « Vignacourt, 80650 Vignacourt, France » :
 // c'est une commune, et non une adresse de rue.
function ptGoogleCommune(value){
  const m=String(value||"").trim().match(/^([^,]+),\s*(\d{5})\s+([^,]+?)(?:,\s*(?:France|FR))?\s*$/i);
  return m&&PRTR.norm(m[1])===PRTR.norm(m[3])?{name:m[3].trim(),postcode:m[2]}:null;
}
// Délai maximal pour un service externe : sans cela, « Calcul en cours… » pouvait rester affiché sans fin.
async function ptFetch(url,opts,ms){
  const c=new AbortController(),t=setTimeout(()=>c.abort(),ms||12000);
  try{return await fetch(url,{...(opts||{}),signal:c.signal});}
  catch(e){throw new Error(e&&e.name==="AbortError"?"Le service de recherche d'adresse ne répond pas. Réessayez dans un instant.":"Le service de recherche d'adresse est injoignable (réseau).");}
  finally{clearTimeout(t);}
}
// Google Agenda donne souvent « CHU Amiens-Picardie⏎1 rond-point du Professeur Christian Cabrol, 80054 Amiens, France ».
// Le service d'adresses refuse ce texte tel quel : on essaie ensuite la rue sans le nom du lieu, sans le numéro,
// puis la commune seule (estimation, et le lieu retenu est affiché).
function ptGeoCandidates(raw){
  const parts=String(raw||"").split(/[\n\r;,]+/).map(x=>x.replace(/\s+/g," ").trim()).filter(x=>x&&!/^(france|fr)$/i.test(x));
  const out=[],add=x=>{x=String(x||"").replace(/\s+/g," ").trim();if(x.length>=2&&!out.includes(x))out.push(x);};
  add(parts.join(" "));
  const noPc=x=>x.replace(/\b\d{5}\b/g," ").replace(/\s+/g," ").trim();
  const streetRx=/\b(?:rue|avenue|av\.?|boulevard|bd\.?|route|chemin|impasse|all[ée]e|place|quai|square|rond[- ]?point|cours|zone|za|zi|lotissement|r[ée]sidence)\b/i;
  const si=parts.findIndex(x=>streetRx.test(x));
  if(si>=0){
    const city=noPc(parts.slice(si+1).join(" "))||noPc(parts[parts.length-1]);
    const street=parts[si].replace(/^\d+\s*(?:bis|ter)?\s+/i,"").trim();
    add(street+" "+city);
    add(parts[si]+" "+city);
  }
  const last=parts.length>1?noPc(parts[parts.length-1]):"";
  if(last)add(last);
  if(parts.length&&!last)add(noPc(parts[0]));
  return out;
}
async function ptGeoOne(q,commune){
  const url="https://data.geopf.fr/geocodage/search?index=address&q="+encodeURIComponent(q)+
    (commune?"&postcode="+encodeURIComponent(commune.postcode):"")+"&limit=5";
  const r=await ptFetch(url,{cache:"no-store"});
  if(!r.ok)throw new Error("Le service de recherche d'adresse est momentanément indisponible.");
  const j=await r.json(), features=(j.features||[]).filter(f=>Array.isArray(f.geometry?.coordinates)&&f.geometry.coordinates.length===2);
  // Pour une commune, privilégier le localisant administratif s'il est proposé.
  const byCommune=!!commune||ptIsCommune(q);
  // Ne pas prendre une commune homonyme si Google fournit son code postal.
  const matches=commune?features.filter(x=>PRTR.norm(x.properties?.city||x.properties?.name||"")===PRTR.norm(commune.name)||
    (x.properties?.type==="municipality"&&PRTR.norm(x.properties?.label||"").includes(PRTR.norm(commune.name)))):features;
  const f=byCommune?(matches.find(x=>x.properties?.type==="municipality")||matches[0]):matches[0];
  if(!f)return null;
  if(f.properties?.score!=null&&Number(f.properties.score)<0.45)return {weak:true};
  return {lon:+f.geometry.coordinates[0],lat:+f.geometry.coordinates[1],label:f.properties?.label||q};
}
async function ptGeo(address) {
  const commune=ptGoogleCommune(address);
  const q=commune?commune.name:String(address||"").trim();
  if(q.length<2)throw new Error("Renseignez une commune ou une adresse.");
  const tries=commune?[q]:ptGeoCandidates(q);
  if(!tries.length)throw new Error("Renseignez une commune ou une adresse.");
  let weak=false;
  for(const t of tries){
    const res=await ptGeoOne(t,commune);
    if(res&&res.weak){weak=true;continue;}
    if(res)return res;
  }
  if(weak)throw new Error("Adresse trop imprécise : complétez-la.");
  throw new Error("Lieu introuvable. Indiquez la commune ou une adresse précise.");
}
async function ptSavePlace(form) {
  const fd=new FormData(form), id=sheetCtx?.ptPlace, returnTrip=sheetCtx?.ptReturnTrip||"";
  const label=String(fd.get("label")||"").trim(),address=String(fd.get("address")||"").trim(),keywords=String(fd.get("keywords")||"").trim();
  if(!label||!address){toast("Indiquez le nom et l'adresse.");return;}
  const duplicate=PRTR.duplicatePlace({label,address,keywords},PT.places||[],id);
  if(duplicate){toast("Lieu déjà enregistré ("+duplicate.reason+") : "+duplicate.place.label+". Modifiez sa fiche.");return;}
  const is_home=fd.has("is_home");
  if(is_home&&ptHome()&&ptHome().id!==id){toast("Modifiez le domicile existant.");return;}
  const btn=form.querySelector("[type=submit]");if(btn)btn.disabled=true;
  try{
    // Choix fait dans la liste de propositions : coordonnées connues, rien d'autre à confirmer.
    const lon=Number(fd.get("geo_lon")),lat=Number(fd.get("geo_lat")),picked=String(fd.get("geo_label")||"");
    let coords;
    if(fd.get("geo_lon")&&fd.get("geo_lat")&&Number.isFinite(lon)&&Number.isFinite(lat)&&picked&&picked===address){
      coords={lon,lat,label:picked};
    }else{
      coords=await ptGeo(address);
      const ok=confirm("Adresse trouvée : "+coords.label+"\n\nEst-ce bien ce lieu ?");
      if(!ok)return;
    }
    // Relire la base juste avant l'écriture (deux appareils peuvent ajouter un lieu).
    const current=await sb.from("child_trip_places").select("id,label,address,keywords,is_home").eq("household_id",S.hh.id);
    if(current.error)throw current.error;
    const dup=PRTR.duplicatePlace({label,address:coords.label,keywords},current.data||[],id);
    if(dup)throw new Error("Lieu déjà enregistré ("+dup.reason+") : "+dup.place.label+".");
    const row={household_id:S.hh.id,label,address:coords.label,keywords,is_home,longitude:coords.lon,latitude:coords.lat};
    const q=id?sb.from("child_trip_places").update(row).eq("id",id).eq("household_id",S.hh.id):sb.from("child_trip_places").insert(row);
    const {data,error}=await q.select("id");
    if(error)throw error;
    closeSheet();await ptLoad(true);
    const ev=returnTrip?PT.suggestions.find(x=>x.key===returnTrip):null;
    const newPlaceId=data?.[0]?.id||(PT.places||[]).find(x=>x.label===label)?.id;
    if(ev&&newPlaceId)ptTripForm(ev,newPlaceId);
    toast("Lieu favori enregistré. Il sera proposé dans les destinations.");
  }catch(e){toast("Lieu non enregistré : "+(e.code==="23505"?"nom ou adresse déjà enregistré.":e.message));}
  finally{if(btn&&btn.isConnected)btn.disabled=false;}
}
const ptPlaceById = id => (PT.places||[]).find(p=>p.id===id);
// Lieu indiqué dans le rendez-vous Google : une fois le trajet confirmé (donc vérifié par vous), il rejoint les lieux
// habituels. Rien n'est ajouté si un lieu équivalent existe déjà ou si l'adresse ne peut pas être repérée.
async function ptAutoPlace(ev,f){
  if(!ev||f.destination!=="google")return null;
  const loc=String(ev.location||"").trim();
  if(!loc)return null;
  const address=ptCommuneSuggestion(loc);
  if(!address)return null;
  const first=loc.split(",")[0].trim();
  const gc=ptGoogleCommune(loc);
  const label=(gc?gc.name:ptIsCommune(address)?address:(PRTR.norm(ev.title).includes("pp")?"Ping-pong":first)).slice(0,90);
  if(PRTR.duplicatePlace({label,address,keywords:""},PT.places||[],""))return null;
  const coords=await ptGeo(address);
  const current=await sb.from("child_trip_places").select("id,label,address,keywords,is_home").eq("household_id",S.hh.id);
  if(current.error||PRTR.duplicatePlace({label,address:coords.label,keywords:""},current.data||[],""))return null;
  const {data,error}=await sb.from("child_trip_places").insert({household_id:S.hh.id,label,address:coords.label,keywords:"",is_home:false,longitude:coords.lon,latitude:coords.lat}).select("id");
  if(error)return null;
  return {id:data?.[0]?.id,label};
}
// Retire un lieu habituel (jamais le domicile). Les trajets déjà confirmés gardent leur texte : rien n'est modifié.
async function ptRemovePlace(id,silent){
  const place=ptPlaceById(id);
  if(!place||place.is_home){toast("Le domicile ne peut pas être supprimé : modifiez-le à la place.");return;}
  if(!silent&&!confirm("Supprimer le lieu « "+place.label+" » ?\n\nLes trajets déjà confirmés ne changent pas. Vous pourrez le rajouter plus tard."))return;
  const {error}=await sb.from("child_trip_places").delete().eq("id",id).eq("household_id",S.hh.id);
  if(error){toast("Impossible de supprimer le lieu : "+error.message);return;}
  closeSheet();await ptLoad(true);softRender();
  toast("Lieu « "+place.label+" » supprimé.");
}

function ptCalendarsSheet() {
  const picked=new Set(prSet().trip_cals||prSet().cals||[]);
  if(!G.list.length) {
    openSheet("Agendas des trajets",'<p class="muted small">La liste des agendas Google est indisponible pour le moment.</p><button class="btn" data-act="prGConnect">Connecter Google Agenda</button> <button class="btn" data-act="ptCals">Réessayer</button>');
    if(G.connected)gFetch().then(()=>{if(document.querySelector("#sheet").open)ptCalendarsSheet();});
    return;
  }
  openSheet("Agendas des trajets",'<p class="muted small">Choisissez les agendas des activités et rendez-vous. Ce choix ne change pas les agendas analysés pour les présences.</p>'+
    '<form data-form="ptCals">'+G.list.map(c=>'<label class="pr-krow"><input type="checkbox" name="calendar" value="'+ptEsc(c.id)+'"'+(picked.has(c.id)?' checked':'')+'><span class="pr-kn"><b>'+ptEsc(c.name)+'</b></span></label>').join("")+
    '<div class="sheet-sticky btns"><button class="btn primary block" type="submit">Enregistrer les agendas</button></div></form>');
}
async function ptSaveCalendars(form) {
  const cals=[...new Set(new FormData(form).getAll("calendar"))];
  await prSaveSet({trip_cals:cals});
  PT.monthSynced="";PT.suggestions=[];PT.ruleExcluded=[];closeSheet();softRender();if(cals.length)ptSync(true);
}
function ptRuleKey(ev){
  return PRTR.motifKey(ev,PR.data.children);
}
function ptRuleLabel(ev){
  const key=ptRuleKey(ev);
  return key==="pp"?"Ping-pong":key?key.slice(0,1).toUpperCase()+key.slice(1):"Cette activité";
}
function ptOuting(ev){
  return PRTR.groupCandidates(ev,PT.suggestions,PR.data.children,PT.places||[]);
}
function ptGoogleDifferent(ev,place) {
  if(!ev?.location||!place)return false;
  const google=PRTR.norm(ev.location).replace(/ france$/,"");
  const address=PRTR.norm(place.address), label=PRTR.norm(place.label);
  if(!google||google===address||google===label||google===PRTR.norm(place.label+" "+place.address))return false;
  // Une commune Google et un favori situé dans cette commune sont compatibles.
  if(ptIsCommune(ev.location)&&(" "+address+" ").includes(" "+google+" "))return false;
  // Un lieu précis différent mérite toujours un contrôle par l'utilisateur.
  return true;
}
function ptTripForm(ev,presetDestinationId=""){
  // Ouvrir une autre fiche hors de la file arrête le mode enchaîné.
  if(PT.batch.length&&PT.batch[0]!==ev.key){PT.batch=[];PT.batchTotal=0;}
  const home=ptHome(), resolved=PRTR.resolvedLocation(ev,PT.places||[]);
  const dst=(presetDestinationId&&ptPlaceById(presetDestinationId))||resolved.place;
  const childrenLabel=ptEventIds(ev).map(id=>prChild(id)?.first_name||"Enfant").join(", ");
  PT.current=ev;
  PT.calculated=null;
  const outing=ptOuting(ev);
  const groupable=outing.filter(x=>x.key!==ev.key);
  const groupHtml=groupable.length?'<div class="pr-note"><b>Un seul déplacement pour plusieurs enfants ?</b><p class="muted small">Cochez les autres rendez-vous effectués pendant la même sortie. Les kilomètres ne seront comptés qu’une fois.</p>'+
    groupable.map(x=>'<label class="field" style="display:flex;flex-direction:row;align-items:center;gap:8px"><input type="checkbox" name="pt_group" value="'+ptEsc(x.key)+'"'+(/\bcoiffeur\b/.test(PRTR.norm(ev.title))?' checked':'')+'> <span>'+ptEsc(prChild(x.child_id)?.first_name||"Enfant")+' — '+ptEsc(x.title)+(x.local_time&&x.local_time!=="jour"?" ("+ptEsc(x.local_time)+")":"")+'</span></label>').join("")+
    '</div>':'';
  const batchBanner=PT.batch.length&&PT.batch[0]===ev.key
    ?'<div class="pr-note"><b>Sélection du mois · '+(PT.batchTotal-PT.batch.length+1)+' / '+PT.batchTotal+
      '</b><p class="muted small">Vérifiez la distance de ce déplacement, puis confirmez pour passer au suivant.</p>'+
      '<button type="button" class="btn" data-act="ptBatchStop">Arrêter la sélection</button></div>':'';
  openSheet("Trajet · "+childrenLabel,batchBanner+'<div class="card"><button type="button" data-act="ptOpenAgenda" data-v="'+ptEsc(ev.key)+'" style="display:block;width:100%;text-align:left;padding:0;border:0;background:none;color:inherit;cursor:pointer" aria-label="Modifier le rendez-vous dans Google Agenda">'+
    '<strong>'+ptEsc(ev.title)+'</strong><div class="muted small" style="margin-top:5px">'+ptEsc(prDL(ev.day))+'</div>'+
    '<div class="muted small" style="margin-top:9px;color:#91ddff;font-weight:700">✎ Modifier dans l’agenda ›</div></button></div>'+
    '<div class="pr-note" style="margin:8px 0 14px"><strong>Ce déplacement n’est pas pris en charge ?</strong>'+
    '<div class="btns" style="margin-top:8px"><button type="button" class="btn block" data-act="ptIgnore" data-v="'+ptEsc(ev.key)+'">Ignorer uniquement ce rendez-vous (0 km)</button></div>'+
    (outing.length>1?'<div class="btns"><button type="button" class="btn block" data-act="ptIgnoreOuting" data-v="'+ptEsc(ev.key)+'">Ignorer toute la sortie ('+outing.length+' rendez-vous)</button></div>':'')+
    '<div class="btns"><button type="button" class="btn block" data-act="ptIgnoreMotif" data-v="'+ptEsc(ev.key)+'">Toujours ignorer « '+ptEsc(ptRuleLabel(ev))+' »</button></div>'+
    '<p class="muted small">Le motif exclu s’applique aux rendez-vous de tous les enfants. Les trajets déjà confirmés ne changent pas.</p></div>'+
    '<form data-form="ptTrip">'+
    '<label class="field"><span class="label">Départ (domicile par défaut)</span><select class="input" name="origin">'+ptOptions(home?.id||"other")+'</select></label>'+
    '<label class="field"><span class="label">Adresse de départ à saisir</span><input class="input" name="origin_text" placeholder="Commune ou adresse (ex. Amiens)" autocomplete="off"></label>'+
    '<label class="field"><span class="label">Destination</span><select class="input" name="destination">'+
    (ev.location?'<option value="google"'+(!dst?' selected':'')+'>Adresse du rendez-vous Google</option>':"")+
    ptOptions(dst?.id||(!ev.location?"other":"google"))+'</select></label>'+
    '<label class="field"><span class="label">Adresse de destination à saisir</span><input class="input" name="destination_text" placeholder="Commune ou adresse (ex. Amiens)" autocomplete="off"></label>'+
    (dst?'<p class="muted small">Lieu favori : '+ptEsc(dst.label)+'. Inutile de saisir une adresse dans Google.</p>':
      ev.location?'<p class="muted small">Commune ou lieu fourni par Google Agenda : '+ptEsc(ev.location)+'. Une fois le trajet confirmé, il sera ajouté automatiquement à vos lieux habituels (vous pourrez le modifier ou le supprimer).</p>':
      '<p class="muted small">Choisissez une commune ou un lieu favori, sans obligation de renseigner une rue.</p>')+
    (dst&&ptGoogleDifferent(ev,dst)?'<div class="pr-note warn"><b>Vérifier le lieu :</b> Google indique « '+ptEsc(ev.location)+
      ' » et le favori suggère « '+ptEsc(dst.label)+' — '+ptEsc(dst.address)+
      ' ». Si le rendez-vous est exceptionnel, choisissez « Adresse du rendez-vous Google » dans le menu Destination.</div>':'')+
    '<div class="btns" style="margin:8px 0 12px"><button type="button" class="btn" data-act="ptSaveDestination">☆ Enregistrer cette destination en favori</button></div>'+
    '<label class="field"><span class="label">Type de déplacement</span><select class="input" name="trip_mode">'+
    [['four','Deux allers-retours (déposer puis rechercher)'],['round','Un aller-retour'],['one','Aller simple'],['custom','Retour à une autre adresse']].map(([value,label])=>'<option value="'+value+'"'+(ev.mode===value?' selected':'')+'>'+label+'</option>').join("")+
    '</select></label>'+
    '<label class="field"><span class="label">Lieu de retour (uniquement pour le mode personnalisé)</span><select class="input" name="return_to">'+ptOptions(home?.id||"other")+'</select></label>'+
    '<label class="field"><span class="label">Adresse de retour à saisir</span><input class="input" name="return_text" placeholder="Commune ou adresse (ex. Amiens)" autocomplete="off"></label>'+
    groupHtml+
    '<div class="pr-note">Les trajets scolaires ne sont jamais proposés. Les kilomètres restent une estimation tant que vous ne les avez pas validés.</div>'+
    '<div id="ptDistance" class="pr-note">Aucune distance calculée.</div>'+
    '<div class="btns"><button type="button" class="btn" data-act="ptCalc">Calculer les kilomètres</button>'+
    '<button type="button" class="btn" data-act="ptManualShow">Saisir les km réels</button></div>'+
    '<label class="field" data-pt-manual style="display:none"><span class="label">Distance réellement parcourue (km)</span>'+
    '<input class="input" name="manual_km" type="number" min="0.1" max="99999" step="0.1" inputmode="decimal" placeholder="Ex. 24,5">'+
    '<small class="muted">Utilisez cette option si le calcul automatique échoue. Le kilométrage sera marqué comme saisi manuellement.</small>'+
    '<button class="btn" type="button" data-act="ptManualApply">Utiliser cette distance</button></label>'+
    '<div class="sheet-sticky btns"><button class="btn primary block" type="submit" '+(ev.day>today()?'disabled':'')+'>Confirmer le déplacement effectué</button></div>'+
    (ev.day>today()?'<p class="muted small">La confirmation sera possible le jour du rendez-vous ou après.</p>':'')+
    '</form>',{ptTrip:ev.key});
  ptUpdateTripFields(document.querySelector('#sheetIn form[data-form="ptTrip"]'));
  ptAutoCalc(120);
}
// Calcul des kilomètres lancé tout seul (ouverture de la fiche, changement d'un champ) : « Confirmer » est alors immédiat.
let ptAutoTimer=0;
function ptAutoCalc(delay){
  clearTimeout(ptAutoTimer);
  ptAutoTimer=setTimeout(()=>{
    const form=document.querySelector('#sheetIn form[data-form="ptTrip"]');
    if(!form||!sheetCtx?.ptTrip)return;
    const f=ptFields(form);
    if(String(f.manual_km||"").trim())return; // distance saisie à la main : ne pas la recalculer
    const need=(sel,txt)=>sel!=="other"||String(txt||"").trim().length>=2;
    if(!need(f.origin,f.origin_text)||!need(f.destination,f.destination_text)||(f.trip_mode==="custom"&&!need(f.return_to,f.return_text)))return;
    if(f.destination==="google"&&!String(PT.current?.location||"").trim())return;
    ptCalculate(true);
  },delay);
}
// Édition de l'événement Google exact, dans le formulaire Agenda Maisonnée.
async function ptOpenAgenda(key){
  const record=key.startsWith("history:")?(PT.records||[]).find(x=>x.id===key.slice(8)):null;
  const ev=record?null:PT.suggestions.find(x=>x.key===key);
  if(!ev&&!record)return toast("Ce trajet n’est plus disponible. Actualisez la page.");
  const calendar=record?.calendar_id||ev?.calendar, event_id=record?.event_id||ev?.event_id;
  if(!calendar||!event_id)return toast("Ce trajet n’est pas lié à un événement Google modifiable.");
  const back={key:ev?.key||"",calendar,event_id,month:PT.month,recordId:record?.id||""};
  try{
    if(!(await gEnsure()))throw new Error("Reconnectez Google Agenda dans Ma famille.");
    const full=await gApi("calendars/"+encodeURIComponent(calendar)+"/events/"+encodeURIComponent(event_id));
    if(!full?.start||!full?.end)throw new Error("Rendez-vous Google introuvable.");
    const access=G.list.find(c=>c.id===calendar)?.accessRole;
    if(access&&access!=="owner"&&access!=="writer"){
      const link=full.htmlLink?'<p><a class="btn" target="_blank" rel="noopener noreferrer" href="'+ptEsc(full.htmlLink)+'">Ouvrir dans Google Agenda</a></p>':"";
      openSheet("Agenda en lecture seule",'<p>Vous ne pouvez pas modifier cet agenda depuis Maisonnée.</p>'+link+
        '<button type="button" class="btn block" data-act="ptBackToTrip">← Retour au trajet</button>',{ptTripReturn:back});
    }else{
      const row=gToForm({id:full.id,title:full.summary||ev?.title||record?.title,place:full.location||"",
        desc:full.description||"",gs:full.start,ge:full.end});
      if(!full.reminders||full.reminders.useDefault)row.gDefault=true;
      else row.reminders=(full.reminders.overrides||[]).map(x=>x.minutes);
      eventSheet(row,null,!!row.start_time,{cal:calendar,id:event_id,rec:!!full.recurringEventId,colorId:full.colorId||""});
      sheetCtx.ptTripReturn=back;
      document.querySelector('#sheetIn form[data-form="event"]')?.insertAdjacentHTML("afterbegin",
        '<button type="button" class="btn" data-act="ptBackToTrip" style="margin-bottom:12px">← Retour au trajet</button>');
    }
    const close=document.querySelector('#sheetIn .sheet-top [data-act="closeSheet"]');
    if(close)close.dataset.act="ptBackToTrip";
  }catch(e){toast("Ouverture de l’agenda impossible : "+(e.message||"erreur Google"));}
}
function ptBackToTrip(back=sheetCtx?.ptTripReturn){
  if(!back)return;
  if(back.recordId){ptEditSheet(back.recordId);return;}
  const ev=PT.suggestions.find(x=>x.key===back.key)||
    PT.suggestions.find(x=>x.calendar===back.calendar&&x.event_id===back.event_id);
  if(ev)ptTripForm(ev);
  else{closeSheet();softRender();toast("Événement introuvable dans les trajets de ce mois.");}
}
async function ptAfterGoogleEventSave(back,updated){
  if(!back)return;
  try{
    if(back.recordId){
      await ptLoad(true);
      ptEditSheet(back.recordId);
      toast("Agenda mis à jour. Le trajet déjà confirmé et ses kilomètres restent inchangés.");
      return;
    }
    const newDay=updated?.start?PRC.eventDays(updated)?.start:null;
    if(newDay&&newDay.slice(0,7)!==PT.month){
      PT.month=newDay.slice(0,7);PT.suggestions=[];PT.ruleExcluded=[];
      PT.selected.clear();PT.batch=[];PT.batchTotal=0;
    }
    await ptLoad(true);
    PT.monthSynced="";
    await ptSync(true);
    const ev=PT.suggestions.find(x=>x.calendar===back.calendar&&x.event_id===back.event_id);
    if(ev){ptTripForm(ev);toast("Rendez-vous modifié. Recalculez les kilomètres du trajet.");}
    else{closeSheet();render();toast("Rendez-vous modifié. Il n’est plus proposé comme trajet : vérifiez la date et les enfants.");}
  }catch(e){
    closeSheet();render();
    toast("Rendez-vous modifié, mais actualisation des trajets impossible : "+(e.message||"erreur Google"));
  }
}

function ptFields(form){
  const fd=new FormData(form),values=Object.fromEntries(fd.entries());
  values.pt_group=fd.getAll("pt_group").sort().join(",");
  return values;
}
function ptUpdateTripFields(form){
  if(!form)return;
  const toggle=(name,on)=>{const el=form.querySelector('[name="'+name+'"]');if(el){const f=el.closest(".field");if(f)f.style.display=on?"":"none";}};
  const get=name=>form.querySelector('[name="'+name+'"]')?.value;
  toggle("origin_text",get("origin")==="other");
  toggle("destination_text",get("destination")==="other");
  const custom=get("trip_mode")==="custom";
  toggle("return_to",custom);
  toggle("return_text",custom&&get("return_to")==="other");
}
function ptIsCommune(text){
  // Une commune suffit pour l'estimation ; une voie ou un numéro de bâtiment
  // signale au contraire une adresse précise.
  const t=String(text||"").trim();
  return !!ptGoogleCommune(t) || (!!t && !/\b(?:rue|avenue|av\.?|boulevard|bd\.?|route|chemin|impasse|allée|allee|place|quai|square)\b/i.test(t)
    && !/\b\d{1,4}\s+[A-Za-zÀ-ÿ]/.test(t));
}
function ptCommuneSuggestion(value){
  const v=String(value||"").trim();
  if(ptIsCommune(v))return v.replace(/,?\s*France\s*$/i,"").trim();
  return v;
}
function ptSaveDestination(){
  const form=document.querySelector('#sheetIn form[data-form="ptTrip"]');
  const ev=PT.suggestions.find(x=>x.key===sheetCtx?.ptTrip);
  if(!form||!ev)return;
  PT.current=ev;
  const f=ptFields(form);
  if(f.destination!=="other"&&f.destination!=="google"){
    const place=ptPlaceById(f.destination);
    if(place){toast("Ce lieu est déjà enregistré : "+place.label+". Vous pouvez le modifier dans Lieux habituels.");return;}
  }
  const input=f.destination==="google"?ev.location:String(f.destination_text||"").trim();
  const address=ptCommuneSuggestion(input);
  if(!address){toast("Indiquez d'abord une commune ou une destination.");return;}
  const city=ptIsCommune(address);
  const label=city?address:(PRTR.norm(ev.title).includes("pp")?"Ping-pong":address);
  ptPlaceForm(null,{label,address,keywords:"",tripKey:ev.key});
}
function ptSelected(key,manual){
  if(key==="google"){
    const label=PT.current?.location||"";
    return {label,coords:null,precision:ptIsCommune(label)?"commune":"adresse"};
  }
  if(key==="other"){
    const label=String(manual||"").trim();
    return {label,coords:null,precision:ptIsCommune(label)?"commune":"adresse"};
  }
  const p=ptPlaceById(key);
  if(!p)throw new Error("Sélectionnez un lieu valide.");
  return {label:p.label+" — "+p.address,coords: Number.isFinite(p.longitude)&&Number.isFinite(p.latitude)?{lon:p.longitude,lat:p.latitude}:null,
    precision:ptIsCommune(p.address)?"commune":"adresse"};
}
async function ptCoordinates(place) {
  if(place.coords)return {...place.coords,resolved:place.label};
  const r=await ptGeo(place.label);
  return {lon:r.lon,lat:r.lat,resolved:r.label};
}
async function ptRoute(a,b){
  const valid=p=>Number.isFinite(Number(p?.lon))&&Number.isFinite(Number(p?.lat))&&
    Number(p.lon)>=-180&&Number(p.lon)<=180&&Number(p.lat)>=-90&&Number(p.lat)<=90;
  if(!valid(a)||!valid(b))throw new Error("Coordonnées incomplètes. Vérifiez les adresses de départ et d'arrivée.");
  const url="https://data.geopf.fr/navigation/itineraire";
  const failures=[];
  // Les deux moteurs IGN documentés ont des graphes et règles de calcul distincts.
  // Le second peut réussir si le premier ne peut raccorder l'adresse à une route.
  for(const resource of ["bdtopo-osrm","bdtopo-valhalla"]){
    const params=new URLSearchParams({
      resource,start:a.lon+","+a.lat,end:b.lon+","+b.lat,
      profile:"car",optimization:"fastest",distanceUnit:"kilometer"
    });
    try {
      const response=await ptFetch(url+"?"+params,{cache:"no-store",headers:{Accept:"application/json"}},20000);
      if(!response.ok){
        let detail="";
        try{
          const error=await response.json();
          detail=String(error?.message||error?.detail||error?.error||"").slice(0,180);
        }catch(_){}
        failures.push(resource+" HTTP "+response.status+(detail?" ("+detail+")":""));
        if(response.status===401||response.status===403||response.status===429)break;
        continue;
      }
      const data=await response.json();
      const km=Number(data?.distance);
      if(Number.isFinite(km)&&km>=0)return km;
      failures.push(resource+" : réponse sans distance routière valide");
    }catch(e){failures.push(resource+" : réseau indisponible");}
  }
  throw new Error("Le service IGN n'a pas trouvé de trajet routier. "+
    failures.join(" ; ")+". Vérifiez les adresses ou saisissez les km réels manuellement.");
}
function ptShowManual(){
  const form=document.querySelector('#sheetIn form[data-form="ptTrip"]');
  if(!form)return;
  const section=form.querySelector("[data-pt-manual]");
  if(section){section.style.display="";section.querySelector("input")?.focus();}
}
function ptManualApply(){
  const form=document.querySelector('#sheetIn form[data-form="ptTrip"]');
  if(!form||!sheetCtx?.ptTrip)return;
  const ev=PT.suggestions.find(x=>x.key===sheetCtx.ptTrip);
  if(!ev)return;
  clearTimeout(ptAutoTimer);ptCalcSeq++; // annule un calcul automatique en cours
  const f=ptFields(form),km=Number(String(f.manual_km||"").replace(",","."));
  if(!Number.isFinite(km)||km<=0||km>99999){toast("Indiquez une distance réelle valide, supérieure à 0 km.");return;}
  let from,to,back;
  try{
    PT.current=ev;
    from=ptSelected(f.origin,f.origin_text);
    to=ptSelected(f.destination,f.destination_text);
    back=ptSelected(f.return_to,f.return_text);
    if(!from.label||!to.label)throw new Error("Indiquez le départ et la destination avant de saisir les kilomètres.");
    if(f.trip_mode==="custom"&&!back.label)throw new Error("Indiquez l'adresse de retour.");
  }catch(e){toast(e.message);return;}
  const rounded=Math.round(km*10)/10;
  PT.calculated={key:ev.key,signature:JSON.stringify(f),km:rounded,
    done:[{from:from.label,to:to.label,km:rounded,source:"manual"}],
    from:from.label,to:to.label,back:back.label,mode:f.trip_mode,manual:true};
  const panel=form.querySelector("#ptDistance");
  if(panel)panel.textContent="Distance saisie manuellement : "+ptFmt(rounded)+
    " km au total. Aucun calcul routier automatique n'a été validé.";
}
let ptCalcSeq=0;
async function ptCalculate(quiet){
  const form=document.querySelector("#sheetIn form[data-form=ptTrip]");
  if(!form||!sheetCtx?.ptTrip)return;
  const ev=PT.suggestions.find(x=>x.key===sheetCtx.ptTrip);if(!ev)return;
  PT.current=ev;
  const seq=++ptCalcSeq;
  const f=ptFields(form), panel=document.querySelector("#ptDistance");
  PT.calculated=null;if(panel)panel.textContent="Calcul en cours…";
  try{
    const from=ptSelected(f.origin,f.origin_text),to=ptSelected(f.destination,f.destination_text);
    const back=ptSelected(f.return_to,f.return_text);
    if(!from.label||!to.label)throw new Error("Indiquez l’adresse de départ et celle d’arrivée.");
    if(f.trip_mode==="custom"&&!back.label)throw new Error("Indiquez le lieu de retour.");
    const locs=PRTR.legs(f.trip_mode,from,to,back);
    const estimateCommune=[from,to,...(f.trip_mode==="custom"?[back]:[])].some(x=>x.precision==="commune");
    // Lieux puis trajets calculés en parallèle (avant : l'un après l'autre).
    const uniq=[];
    for(const pair of locs)for(const place of pair)if(!uniq.some(u=>u.label===place.label))uniq.push(place);
    const resolvedPlaces=await Promise.all(uniq.map(pl=>ptCoordinates(pl)));
    const coords=new Map(uniq.map((pl,i)=>[pl.label,resolvedPlaces[i]]));
    const legKeys=new Map();
    for(const [a,b] of locs){const k=a.label+"⇒"+b.label;if(!legKeys.has(k))legKeys.set(k,[a,b]);}
    const cache=new Map(await Promise.all([...legKeys].map(async([k,[a,b]])=>[k,await ptRoute(coords.get(a.label),coords.get(b.label))])));
    const done=locs.map(([a,b])=>({from:a.label,to:b.label,km:Math.round(cache.get(a.label+"⇒"+b.label)*10)/10}));
    if(seq!==ptCalcSeq)return; // une saisie plus récente a relancé le calcul
    const km=PRTR.total(done.map(x=>x.km));
    if(km<=0)throw new Error("La distance est nulle. Vérifiez les adresses.");
    PT.calculated={key:ev.key,signature:JSON.stringify(f),km,
      done:done.map(x=>({...x,source:estimateCommune?"estimate-commune":"routing"})),
      from:from.label,to:to.label,back:back.label,mode:f.trip_mode};
    if(panel)panel.textContent=done.map(x=>x.from+" → "+x.to+" : "+ptFmt(x.km)+" km").join(" · ")+" | Total estimé : "+ptFmt(km)+" km."+
      (estimateCommune?" Estimation entre communes : la distance jusqu’à l’adresse exacte peut différer.":" Distance calculée selon les adresses indiquées.")+
      " Lieux retenus : "+[...coords.entries()].map(([source,point])=>source+" = "+point.resolved).join(" ; ");
  }catch(e){if(seq!==ptCalcSeq||!panel)return;panel.textContent=(quiet?"Calcul automatique impossible : ":"Calcul impossible : ")+e.message+
      " Vous pouvez essayer une adresse plus précise ou utiliser « Saisir les km réels ».";}
}
async function ptSaveTrip(form) {
  const ev=PT.suggestions.find(x=>x.key===sheetCtx?.ptTrip);
  let calc=PT.calculated;
  const fresh=()=>!!(ev&&calc&&calc.key===ev.key&&calc.signature===JSON.stringify(ptFields(form)));
  if(ev&&ev.day>today()){toast("Impossible de confirmer un trajet futur.");return;}
  if(ev&&!fresh()){
    // Un seul geste : on calcule les kilomètres, puis on demande de valider la distance obtenue.
    const b0=form.querySelector('[type="submit"]');if(b0)b0.disabled=true;
    try{await ptCalculate();}finally{if(b0&&b0.isConnected)b0.disabled=false;}
    calc=PT.calculated;
    if(!fresh()){toast("Calcul impossible : corrigez les adresses ou saisissez les km réels.");return;}
    if(!confirm("Distance calculée : "+ptFmt(calc.km)+" km au total ("+calc.from+" → "+calc.to+").\n\nConfirmer ce déplacement ?"))return;
  }
  if(!fresh()){toast("Calculez d’abord les kilomètres pour ce trajet.");return;}
  const keys=new FormData(form).getAll("pt_group");
  const extras=keys.map(key=>PT.suggestions.find(x=>x.key===key));
  if(extras.some(x=>!x)||extras.length>11){
    toast("Les rendez-vous sélectionnés ont changé. Rouvrez cette fiche.");return;
  }
  const allowed=PRTR.groupCandidates(ev,PT.suggestions,PR.data.children,PT.places||[]);
  if(extras.some(x=>!allowed.includes(x))){
    toast("Ces rendez-vous ne peuvent pas être regroupés. Rouvrez la fiche.");return;
  }
  const selected=[ev,...extras], row={
    household_id:S.hh.id,child_id:ev.child_id,calendar_id:ev.calendar,event_id:ev.event_id,
    event_fingerprint:ev.fingerprint,day:ev.day,title:ev.title,category:ev.kind,
    origin_label:calc.from,destination_label:calc.to,return_label:calc.back,
    trip_mode:calc.mode,calculated_km:calc.manual?0:calc.km,distance_km:calc.km,legs:calc.done
  };
  const linked=selected.flatMap(x=>ptEventIds(x).map(child_id=>({
    child_id,calendar_id:x.calendar,event_id:x.event_id,
    event_fingerprint:x.fingerprint,title:x.title,day:x.day
  })));
  const fields=ptFields(form);
  const btn=form.querySelector('[type="submit"]');if(btn)btn.disabled=true;
  try{
    // La fonction SQL écrit le trajet et ses liens dans une seule transaction.
    // Unicité par enfant et rendez-vous : aucune deuxième comptabilisation.
    const {error}=await sb.rpc("confirm_child_trip_group",{p_trip:row,p_events:linked});
    if(error)throw error;
    // L'écran répond tout de suite : le reste (lieu ajouté, relecture) se fait en arrière-plan.
    PT.calculated=null;closeSheet();
    PT.records=[{...row,id:"tmp-"+Date.now()},...(PT.records||[])];
    PT.suggestions=PT.suggestions.filter(x=>!selected.some(e=>e.key===x.key));
    ptBatchAdvance(selected);
    softRender();
    (async()=>{
      let added=null;
      try{added=await ptAutoPlace(ev,fields);}catch(_){added=null;} // sans conséquence : le trajet est déjà enregistré
      try{await ptLoad(true);}catch(_){}
      if(added&&added.id)toast("Lieu « "+added.label+" » ajouté aux lieux habituels (depuis l'agenda).","Annuler",()=>ptRemovePlace(added.id,true));
    })();
    toast(selected.length>1?"Un seul aller-retour enregistré pour "+selected.length+" rendez-vous.":
      ptEventIds(ev).length>1?"Un seul déplacement enregistré pour "+ptEventIds(ev).length+" enfants.":"Trajet confirmé et enregistré.");
  }catch(e){toast("Trajet non enregistré : "+(/duplicate|unique|23505/i.test(e.message||"")?
    "un de ces rendez-vous est déjà comptabilisé. Aucune ligne supplémentaire n’a été ajoutée.":e.message));}
  finally{if(btn&&btn.isConnected)btn.disabled=false;}
}
// Un rendez-vous ou toute la sortie : enregistrement atomique des marques
// d'exclusion. Un événement confirmé (marque « counted ») ne peut être écarté
// une deuxième fois grâce à la contrainte unique Supabase.
async function ptIgnoreSelection(events,opts) {
  const unique=[...new Map(events.flatMap(ev=>ptEventIds(ev).map(child_id=>
    [child_id+"|"+ev.fingerprint,{...ev,child_id}]))).values()];
  if(!unique.length)return;
  const names=unique.map(ev=>(prChild(ev.child_id)?.first_name||"Enfant")+" : "+ev.title);
  const eventCount=new Set(unique.map(ev=>ev.key)).size;
  const bulk=opts&&opts.bulk;
  const shown=names.slice(0,12).join("\n")+(names.length>12?"\n… et "+(names.length-12)+" autre(s)":"");
  const question=eventCount===1
    ?"Ignorer « "+unique[0].title+" » pour tous les enfants concernés ?"
    :"Ignorer "+(bulk?"ces "+eventCount+" rendez-vous sélectionnés":"les "+eventCount+" rendez-vous de cette sortie")+" ?\n\n"+shown;
  if(!confirm(question+"\n\n0 km sera comptabilisé. Aucun rendez-vous Google ne sera modifié. Vous pourrez rétablir chaque exclusion."))return;
  const rows=unique.map(ev=>({
    household_id:S.hh.id,child_id:ev.child_id,calendar_id:ev.calendar,
    event_id:ev.event_id,event_fingerprint:ev.fingerprint,
    day:ev.day,title:ev.title,decision:"ignored"
  }));
  try{
    // Une seule requête : tout le groupe est accepté ou rien ne l'est.
    const {error}=await sb.from("child_trip_event_marks").insert(rows);
    if(error)throw error;
    const denied=new Set(rows.map(row=>row.child_id+"|"+row.event_fingerprint));
    PT.marks=[...(PT.marks||[]),...rows];
    PT.suggestions=PT.suggestions.filter(ev=>!ptEventIds(ev).some(id=>denied.has(id+"|"+ev.fingerprint)));
    PT.calculated=null;
    closeSheet();ptBatchAdvance(unique);softRender();
    toast(eventCount===1?"Rendez-vous écarté (0 km).":(bulk?eventCount+" rendez-vous écartés (0 km).":"Sortie écartée : "+eventCount+" rendez-vous, 0 km."));
  }catch(e){
    toast("Impossible d'écarter : "+(/duplicate|23505|unique/i.test(e.message||"")
      ?"au moins un de ces rendez-vous a déjà été traité. Actualisez les trajets.":e.message));
  }
}
// Ignorer d'un coup tous les déplacements cochés (0 km) ; les rendez-vous groupés (coiffeur…) partent ensemble.
async function ptIgnoreSelected() {
  const events=ptSelectedTrips().filter(x=>PT.selected.has(x.event.key)).flatMap(x=>x.group);
  if(!events.length){toast("Cochez au moins un déplacement à ignorer.");return;}
  await ptIgnoreSelection(events,{bulk:true});
}
async function ptIgnore(key) {
  const ev=PT.suggestions.find(x=>x.key===key);
  if(ev)await ptIgnoreSelection([ev]);
}
async function ptIgnoreOuting(key) {
  const ev=PT.suggestions.find(x=>x.key===key);
  if(!ev)return;
  const group=ptOuting(ev);
  if(group.length<=1){await ptIgnoreSelection([ev]);return;}
  await ptIgnoreSelection(group);
}
async function ptIgnoreMotif(key) {
  const ev=PT.suggestions.find(x=>x.key===key);
  if(!ev)return;
  const motif_key=ptRuleKey(ev),motif_label=ptRuleLabel(ev);
  if(!motif_key){toast("Motif non reconnu : précisez l'intitulé du rendez-vous.");return;}
  if((PT.rules||[]).some(x=>x.motif_key===motif_key)){
    toast("Ce motif est déjà exclu. Vous pouvez l'autoriser dans les règles.");return;
  }
  if(!confirm("Toujours ignorer « "+motif_label+" » ?\n\nTous les prochains rendez-vous de ce motif, pour tous les enfants du foyer, seront exclus automatiquement (0 km).\n\nLes kilomètres déjà confirmés restent inchangés. Vous pourrez retirer cette règle dans « Règles d’exclusion ». Google Agenda ne sera pas modifié."))return;
  const row={household_id:S.hh.id,motif_key,motif_label};
  try {
    const {error}=await sb.from("child_trip_ignore_rules").insert(row);
    if(error)throw error;
    PT.rules=[...(PT.rules||[]),row];
    const excluded=PT.suggestions.filter(x=>ptRuleKey(x)===motif_key);
    PT.ruleExcluded=[...(PT.ruleExcluded||[]),...excluded];
    PT.suggestions=PT.suggestions.filter(x=>ptRuleKey(x)!==motif_key);
    PT.monthSynced="";
    PT.calculated=null;
    closeSheet();softRender();
    toast("Motif « "+motif_label+" » exclu pour les prochains rendez-vous.");
  }catch(e){
    toast("Règle non enregistrée : "+(/duplicate|23505|unique/i.test(e.message||"")
      ?"ce motif est déjà exclu.":e.message));
  }
}
async function ptRestoreRule(key) {
  const rule=(PT.rules||[]).find(x=>x.motif_key===key);
  if(!rule)return;
  if(!confirm("Retirer la règle « "+rule.motif_label+" » ?\n\nLes rendez-vous de ce motif pourront à nouveau être proposés. Les rendez-vous écartés individuellement resteront écartés."))return;
  const {error}=await sb.from("child_trip_ignore_rules").delete()
    .eq("household_id",S.hh.id).eq("motif_key",key);
  if(error){toast("Impossible de retirer la règle : "+error.message);return;}
  PT.rules=PT.rules.filter(x=>x.motif_key!==key);
  PT.ruleExcluded=[];
  PT.monthSynced="";
  softRender();ptSync(true);
  toast("Règle retirée. Les rendez-vous peuvent à nouveau être proposés.");
}
async function ptRestoreIgnored(childId,fingerprint) {
  const row=(PT.marks||[]).find(x=>x.child_id===childId&&x.event_fingerprint===fingerprint&&x.decision==="ignored");
  if(!row)return;
  const {error}=await sb.from("child_trip_event_marks").delete().eq("household_id",S.hh.id)
    .eq("child_id",childId).eq("event_fingerprint",fingerprint).eq("decision","ignored");
  if(error){toast("Impossible de rétablir : "+error.message);return;}
  PT.marks=PT.marks.filter(x=>x!==row);
  PT.monthSynced="";softRender();ptSync(true);
  toast("Rendez-vous rétabli dans les propositions.");
}
function ptParticipantIds(rec) {
  const ids=(PT.marks||[]).filter(x=>x.trip_id===rec.id&&x.decision==="counted").map(x=>x.child_id);
  return [...new Set(ids.length?ids:[rec.child_id])];
}
function ptParticipantNames(rec) {
  return ptParticipantIds(rec).map(id=>prChild(id)?.first_name||"Enfant").join(", ");
}
function ptEditSheet(id){
  const row=(PT.records||[]).find(x=>x.id===id);if(!row)return;
  openSheet("Corriger le kilométrage",'<form data-form="ptEdit">'+
    (row.calendar_id&&row.event_id?
      '<button type="button" class="pr-krow" data-act="ptOpenAgenda" data-v="history:'+ptEsc(id)+'" style="width:100%;text-align:left;margin-bottom:10px"><span class="pr-kn"><b>'+ptEsc(row.title)+'</b><small>'+ptEsc(prD(row.day))+' · ✎ Modifier dans l’agenda</small></span>›</button>':
      '<p><strong>'+ptEsc(row.title)+'</strong> · '+ptEsc(prD(row.day))+'</p>')+
    '<p class="muted small">Enfants concernés : '+ptEsc(ptParticipantNames(row))+'</p>'+
    '<p class="muted small">Distance calculée initialement : '+ptFmt(row.calculated_km)+' km. Une correction ne modifie pas les événements Google.</p>'+
    '<label class="field"><span class="label">Kilomètres réellement parcourus</span><input class="input" name="distance" type="number" min="0" max="99999" step="0.1" required value="'+Number(row.distance_km)+'"></label>'+
    '<div class="sheet-sticky btns"><button class="btn primary block" type="submit">Enregistrer la correction</button></div>'+
    '</form><div class="btns"><button class="btn" data-act="ptDelete" data-v="'+ptEsc(id)+'">Supprimer ce trajet confirmé</button></div>',{ptEdit:id});
}
async function ptEditSave(form){
  const id=sheetCtx?.ptEdit,km=Number(new FormData(form).get("distance"));
  if(!id||!Number.isFinite(km)||km<0||km>99999)return toast("Distance non valide.");
  const {error}=await sb.from("child_trips").update({distance_km:Math.round(km*10)/10}).eq("id",id).eq("household_id",S.hh.id);
  if(error)return toast(error.message);
  closeSheet();await ptLoad(true);toast("Kilométrage mis à jour.");
}
async function ptDelete(id){
  const rec=(PT.records||[]).find(x=>x.id===id);
  if(!rec||!confirm("Supprimer définitivement ce trajet de l’historique ?"))return;
  const {error}=await sb.from("child_trips").delete().eq("id",id).eq("household_id",S.hh.id);
  if(error)return toast(error.message);
  closeSheet();await ptLoad(true);PT.monthSynced="";ptSync(true);toast("Trajet supprimé.");
}
function ptSourceLabel(row) {
  const sources=(Array.isArray(row.legs)?row.legs:[]).map(x=>x?.source||"");
  if(sources.includes("manual"))return "Km saisis manuellement";
  if(sources.includes("estimate-commune"))return "Estimation entre communes";
  if(sources.includes("routing"))return "Itinéraire routier estimé";
  return "Méthode non précisée";
}
function ptExport(){
  const [from,to]=ptMonthBounds();
  const records=(PT.records||[]).filter(x=>x.day>=from&&x.day<=to&&(!PT.child||ptParticipantIds(x).includes(PT.child)));
  const csv=rows=>rows.map(r=>r.map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(";")).join("\r\n");
  const lines=[["Date","Enfants concernés","Motif","Départ","Destination","Retour","Type","Calculé (km)","Retenu (km)","Origine du kilométrage"]];
  for(const r of records)lines.push([prD(r.day),ptParticipantNames(r),r.title,r.origin_label,r.destination_label,r.return_label,r.trip_mode,ptFmt(r.calculated_km),ptFmt(r.distance_km),ptSourceLabel(r)]);
  lines.push(["TOTAL","","","","","","","",ptFmt(records.reduce((s,r)=>s+Number(r.distance_km),0)),""]);
  prDeliver(new Blob(["\uFEFF"+csv(lines)],{type:"text/csv;charset=utf-8"}),"Trajets-enfants-"+PT.month+".csv");
}
// Les rendez-vous coiffeur successifs restent trois événements Google, mais
// une seule proposition de sortie sur l'écran. Rien n'est compté à ce stade.
function ptDisplayedSuggestions(rows) {
  const done=new Set(),result=[];
  for(const ev of rows){
    if(done.has(ev.key))continue;
    const hair=/\bcoiffeur\b/.test(PRTR.norm(ev.title));
    const group=hair?PRTR.groupCandidates(ev,rows,PR.data.children,PT.places||[]):[ev];
    if(group.length>1){
      for(const x of group)done.add(x.key);
      result.push({event:ev,group});
    }else result.push({event:ev,group:[ev]});
  }
  return result;
}
function ptTripsView(){
  if(!ptAuthorized())return '<div class="pr-panel">Trajets disponibles après connexion au foyer.</div>';
  if(!PT.places&&!PT.loading&&!PT.error)ptLoad();
  if(PT.loading||!PT.places)return '<section class="pr-panel"><h2 class="pr-h">Trajets des enfants</h2><p class="muted">'+ptEsc(PT.error||"Chargement des lieux et de l’historique…")+'</p>'+(PT.error?'<button class="btn" data-act="ptReload">Réessayer</button>':"")+'</section>';
  const [from,to]=ptMonthBounds(),kids=PR.data.children,rec=(PT.records||[]).filter(x=>x.day>=from&&x.day<=to&&(!PT.child||ptParticipantIds(x).includes(PT.child)));
  const suggestions=PT.suggestions.filter(x=>ptIncludesChild(x,PT.child));
  const displayed=ptDisplayedSuggestions(suggestions);
  const total=rec.reduce((s,r)=>s+Number(r.distance_km||0),0);
  // Le total familial compte chaque déplacement UNE fois. Les enfants
  // concernés sont affichés, mais leurs participations ne sont pas additionnées.
  const byKid=kids.filter(c=>rec.some(r=>ptParticipantIds(r).includes(c.id)))
    .map(c=>'<span class="pr-word">'+ptEsc(c.first_name)+' : '+rec.filter(r=>ptParticipantIds(r).includes(c.id)).length+' trajet(s) concerné(s)</span>').join(" ");
  const header='<header class="pt-top"><div><span class="pt-kicker">PRÉSENCES DES ENFANTS</span><h2>Mes trajets</h2></div>'+
    '<div class="pt-top-actions"><button type="button" class="pt-icon-btn" data-act="ptSync" aria-label="Actualiser depuis Google Agenda"'+(PT.syncing?' disabled':'')+'>↻</button>'+
    '<button type="button" class="pt-icon-btn" data-act="ptSettings" aria-label="Réglages des trajets">⚙</button></div></header>'+
    '<div class="pt-monthbar"><button type="button" class="pr-arrow" data-act="ptMonth" data-v="-1" aria-label="Mois précédent">‹</button>'+
    '<label class="pt-month-label"><b>'+ptEsc(ptMonthText())+'</b><small>Changer de mois</small><input type="month" data-pt-month value="'+ptEsc(PT.month)+'" aria-label="Choisir le mois à traiter"></label>'+
    '<button type="button" class="pr-arrow" data-act="ptMonth" data-v="1" aria-label="Mois suivant">›</button></div>';
  const places='<section class="pr-panel"><h2 class="pr-h">Lieux habituels</h2>'+
    '<p class="muted small">Domicile par défaut, mais départ et retour modifiables pour chaque trajet. Les trajets vers l’école sont exclus.</p>'+
    (PT.places||[]).map(p=>'<button class="pr-krow" data-act="ptPlaceEdit" data-v="'+ptEsc(p.id)+'"><span class="pr-kn"><b>'+ptEsc(p.is_home?"Domicile · "+p.label:p.label)+'</b><small>'+ptEsc(p.address)+(p.keywords?' · Google : '+ptEsc(p.keywords):'')+'</small></span>›</button>').join("")+
    '<button class="btn" data-act="ptPlaceNew">+ Ajouter un lieu</button></section>';
  const chosen=displayed.filter(x=>PT.selected.has(x.event.key)&&x.event.day<=today()).length;
  const eligible=displayed.filter(x=>x.event.day<=today()).length;
  let previousDay="";
  const cards=displayed.map(({event:x,group})=>{
    const dayHeader=x.day!==previousDay?'<h4 class="pt-day">'+ptEsc(prD(x.day))+'</h4>':"";
    previousDay=x.day;
    const names=[...new Set(group.flatMap(e=>ptEventIds(e)))].map(id=>prChild(id)?.first_name||"Enfant").join(", ");
    const name=group.length>1?"Coiffeur — "+group.length+" enfants":x.title;
    const future=x.day>today(),checked=PT.selected.has(x.key)&&!future;
    return dayHeader+'<div class="pt-trip'+(checked?' is-selected':'')+(future?' is-future':'')+'">'+
      '<label class="pt-check"><input type="checkbox" data-pt-select="'+ptEsc(x.key)+'" aria-label="Sélectionner '+ptEsc(name)+'"'+(checked?' checked':'')+(future?' disabled':'')+'><span aria-hidden="true"></span></label>'+
      '<button type="button" class="pt-trip-main" data-act="ptTrip" data-v="'+ptEsc(x.key)+'"><b>'+ptEsc(name)+'</b>'+
      '<small>'+ptEsc(names)+(x.location?' · '+ptEsc(x.location):' · Destination à préciser')+'</small>'+
      '<em>'+ptEsc(future?'À venir':group.length>1?'Sortie commune':x.mode==="four"?"Deux allers-retours":"Aller-retour")+'</em></button>'+
      '<span class="pt-chevron" aria-hidden="true">›</span></div>';
  }).join("");
  const syncText=PT.syncing?"Lecture de Google Agenda…":PT.syncError?"Google : "+ptEsc(PT.syncError):
    PT.syncedAt?"Google Agenda actualisé à "+new Date(PT.syncedAt).toLocaleTimeString("fr-FR",{hour:"2-digit",minute:"2-digit"}):"Synchronisation Google en attente";
  const suggestBlock='<section class="pt-panel"><div class="pt-panel-title"><h3>Déplacements proposés</h3><small>'+syncText+'</small></div>'+
    (displayed.length?'<p class="muted small pt-hint">Cochez des déplacements, puis enregistrez-les ou ignorez-les d’un coup (0 km).</p><div class="pt-select-tools"><button type="button" data-act="ptSelectAll"'+(!eligible?' disabled':'')+'>Tout cocher</button>'+
    '<button type="button" data-act="ptClearSelection"'+(!chosen?' disabled':'')+'>Tout décocher</button></div>'+cards:
    '<div class="pt-empty"><b>Aucun trajet à vérifier</b><p>Les trajets confirmés sont dans l’historique. Vous pouvez relire Google Agenda avec ↻.</p></div>')+
    '</section>'+(chosen?'<div class="pt-fixed-cta pt-cta-two"><button type="button" class="btn primary" data-act="ptBatchStart">Enregistrer ('+chosen+')</button>'+
    '<button type="button" class="btn danger" data-act="ptIgnoreSelected">Ignorer ('+chosen+')</button></div><div class="pt-cta-space" aria-hidden="true"></div>':'');
  const ignored=(PT.marks||[]).filter(m=>m.decision==="ignored"&&m.day>=from&&m.day<=to&&(!PT.child||m.child_id===PT.child));
  const automaticallyExcluded=(PT.ruleExcluded||[]).filter(x=>ptIncludesChild(x,PT.child));
  const ignoredHtml='<section class="pr-panel"><details><summary><strong>Rendez-vous écartés ('+ignored.length+')</strong> — 0 km</summary>'+
    '<p class="muted small">Ces rendez-vous ne génèrent aucun kilomètre. Ils restent dans Google Agenda et peuvent être rétablis.</p>'+
    (ignored.length?ignored.map(x=>'<div class="pr-krow"><span class="pr-kn"><b>'+ptEsc(x.title)+'</b><small>'+ptEsc(prD(x.day))+' · '+ptEsc(prChild(x.child_id)?.first_name||"")+'</small></span>'+
    '<button type="button" class="btn small" data-act="ptRestore" data-c="'+ptEsc(x.child_id)+'" data-fp="'+ptEsc(x.event_fingerprint)+'">Rétablir</button></div>').join(""):
    '<p class="muted small">Aucun rendez-vous écarté ce mois-ci.</p>')+'</details></section>';
  const rulesHtml='<section class="pr-panel"><details><summary><strong>Règles d’exclusion ('+(PT.rules||[]).length+')</strong> · '+automaticallyExcluded.length+' rendez-vous masqué(s) ce mois</summary>'+
    '<p class="muted small">Une règle exclut ce motif pour tous les enfants, y compris lors des prochaines synchronisations Google. Les trajets déjà confirmés restent dans l’historique.</p>'+
    ((PT.rules||[]).length?(PT.rules||[]).map(rule=>
      '<div class="pr-krow"><span class="pr-kn"><b>'+ptEsc(rule.motif_label)+'</b><small>Exclusion automatique · 0 km</small></span>'+
      '<button type="button" class="btn small" data-act="ptRestoreRule" data-motif="'+ptEsc(rule.motif_key)+'">Retirer la règle</button></div>'
    ).join(""):'<p class="muted small">Aucun motif exclu en permanence.</p>')+
    (automaticallyExcluded.length?'<details style="margin-top:10px"><summary>Voir les '+automaticallyExcluded.length+' rendez-vous automatiquement écartés</summary>'+
      automaticallyExcluded.map(x=>'<p class="muted small">'+ptEsc(prD(x.day))+' · '+ptEsc(x.title)+' · '+ptEsc(prChild(x.child_id)?.first_name||"")+'</p>').join("")+
      '</details>':'')+'</details></section>';
  const history='<section class="pt-panel"><div class="pt-panel-title"><h3>Trajets confirmés</h3><small>'+rec.length+' sortie(s) · '+ptFmt(total)+' km ce mois</small></div>'+
    (rec.length?rec.map(x=>'<button type="button" class="pt-history-item" data-act="ptEdit" data-v="'+ptEsc(x.id)+'"><span><b>'+ptEsc(x.title)+'</b>'+
    '<small>'+ptEsc(prD(x.day))+' · '+ptEsc(ptParticipantNames(x))+'</small><small>'+ptEsc(x.destination_label)+'</small></span>'+
    '<strong>'+ptFmt(x.distance_km)+' <small>km</small></strong></button>').join(""):
    '<div class="pt-empty"><b>Aucun trajet confirmé</b><p>Les déplacements validés seront affichés ici.</p></div>')+
    '<button type="button" class="btn block pt-export" data-act="ptExport">Exporter le mois (CSV)</button></section>';
  PT.settingsHtml='<div class="pt-settings"><p class="muted small">Agendas Google, lieux habituels et exclusions. Aucun kilomètre confirmé n’est modifié ici.</p>'+
    '<section class="pr-panel"><h2 class="pr-h">Agendas Google</h2><button type="button" class="pr-krow" data-act="ptCals"><span class="pr-kn"><b>Choisir les agendas</b><small>Calendriers des déplacements</small></span>›</button>'+
    '<button type="button" class="pr-krow" data-act="ptSync"><span class="pr-kn"><b>Relire Google Agenda</b><small>Actualiser le mois affiché</small></span>↻</button></section>'+
    places+rulesHtml+ignoredHtml+'</div>';
  const summary='<section class="pt-stats"><div><strong>'+displayed.length+'</strong><small>À vérifier</small></div><div><strong>'+rec.length+'</strong><small>Confirmés</small></div>'+
    '<div><strong>'+ptFmt(total)+'</strong><small>Km validés</small></div></section>';
  const tabs='<nav class="pt-switch" role="tablist" aria-label="Afficher les trajets">'+
    '<button type="button" role="tab" aria-selected="'+(PT.view!=="history")+'" data-act="ptView" data-v="pending">À traiter <span>'+displayed.length+'</span></button>'+
    '<button type="button" role="tab" aria-selected="'+(PT.view==="history")+'" data-act="ptView" data-v="history">Historique <span>'+rec.length+'</span></button></nav>';
  const filter='<label class="pt-filter"><span>Enfants</span><select class="input" data-pt-child><option value="">Tous les enfants</option>'+
    kids.map(c=>'<option value="'+ptEsc(c.id)+'"'+(PT.child===c.id?' selected':'')+'>'+ptEsc(c.first_name)+'</option>').join("")+'</select></label>';
  return '<div class="pr pt pt-v2">'+header+summary+tabs+filter+
    (!ptHome()?'<div class="pr-note warn">Ajoutez votre domicile dans les réglages pour calculer vos trajets.</div>':'')+
    (PT.view==="history"?history:suggestBlock)+'</div>';
}

/* Suggestion discrète dans la fiche de rendez-vous Maisonnée.
   Pas de saisie obligatoire ni de modification automatique de Google Agenda. */
let ptEventPlacesBusy=false;
async function ptEnsureEventPlaces(){
  if(PT.places||ptEventPlacesBusy||!prOn()||!sb)return;
  ptEventPlacesBusy=true;
  try {
    const {data,error}=await sb.from("child_trip_places")
      .select("id,label,address,keywords,is_home").eq("household_id",S.hh.id);
    if(error)throw error;
    if(!PT.places) PT.places=data||[];
  }catch(err){console.warn("Lieux connus indisponibles",err);}
  finally {
    ptEventPlacesBusy=false;
    const form=document.querySelector('#sheetIn form[data-form="event"]');
    if(form)ptUpdateEventPlaceHint(form);
  }
}
function ptUpdateEventPlaceHint(form){
  const hint=form?.querySelector("[data-pt-event-hint]"),location=form?.querySelector('[name="place"]');
  const title=form?.querySelector('[name="title"]');
  if(!hint||!location||!title)return;
  hint.replaceChildren();
  if(!PT.places){
    hint.textContent="Recherche des lieux enregistrés dans Présences…";
    return;
  }
  const places=PRTR.matchingPlaces(title.value,PT.places);
  const known=places.length===1?places[0]:null;
  if(places.length>1) {
    hint.textContent="Plusieurs lieux portent cette abréviation. Vérifiez les lieux favoris dans Présences → Trajets.";
    return;
  }
  if(known){
    const msg=document.createElement("span");
    msg.textContent="Lieu reconnu : "+known.label+". Pour le calcul des kilomètres, il n’est pas nécessaire de remplir « Où » dans Google Agenda.";
    hint.append(msg);
    if(!location.value.trim()) {
      const btn=document.createElement("button");
      btn.type="button";btn.className="linkbtn small";
      btn.dataset.act="ptUsePlace";btn.dataset.place=known.id;
      btn.textContent="Ajouter ce lieu au rendez-vous Google";
      hint.append(document.createTextNode(" "),btn);
    }
  }else if(!location.value.trim()){
    hint.textContent="Lieu facultatif. Vous pouvez le saisir ici ou l'enregistrer une fois dans Présences → Trajets.";
  }else{
    hint.textContent="Cette adresse sera conservée dans le rendez-vous. Vous pourrez aussi choisir un lieu favori dans Trajets.";
  }
  const dl=form.querySelector("#ptEventLocations");
  if(dl){
    dl.replaceChildren();
    for(const p of PT.places.filter(x=>!x.is_home)){
      const o=document.createElement("option");
      o.value=p.address;o.label=p.label;dl.append(o);
    }
  }
}
function ptEnhanceEventSheet(form){
  if(!prOn()||!form||form.dataset.form!=="event"||form.dataset.ptPlacesEnhanced)return;
  const location=form.querySelector('[name="place"]');
  if(!location)return;
  form.dataset.ptPlacesEnhanced="1";
  const datalist=document.createElement("datalist");
  datalist.id="ptEventLocations";
  location.setAttribute("list",datalist.id);
  location.setAttribute("placeholder","Adresse ou lieu favori — facultatif");
  location.parentElement.append(datalist);
  const hint=document.createElement("div");
  hint.className="muted small";hint.dataset.ptEventHint="";
  hint.style.marginTop="5px";
  location.closest("label")?.insertAdjacentElement("afterend",hint);
  const update=()=>ptUpdateEventPlaceHint(form);
  form.querySelector('[name="title"]')?.addEventListener("input",update);
  location.addEventListener("input",update);
  update();ptEnsureEventPlaces();
}
(function ptWatchEventSheets(){
  const target=document.querySelector("#sheetIn");
  if(!target||typeof MutationObserver==="undefined")return;
  const observer=new MutationObserver(()=>{
    const form=target.querySelector('form[data-form="event"]');
    if(form)ptEnhanceEventSheet(form);
  });
  observer.observe(target,{childList:true});
  const open=target.querySelector('form[data-form="event"]');
  if(open)ptEnhanceEventSheet(open);
})();
document.addEventListener("click",async e=>{
  const b=e.target.closest('[data-act^="pt"]');if(!b)return;
  const a=b.dataset.act,v=b.dataset.v;
  if(a==="ptMonth"){
    const [y,m]=PT.month.split("-").map(Number),d=new Date(Date.UTC(y,m-1+Number(v),15));
    ptChangeMonth(d.getUTCFullYear()+"-"+String(d.getUTCMonth()+1).padStart(2,"0"));
  }else if(a==="ptView"){if(v==="pending"||v==="history"){PT.view=v;softRender();}}
   else if(a==="ptSettings")openSheet("Réglages des trajets",PT.settingsHtml||"Aucun réglage disponible.");
   else if(a==="ptReload")ptLoad(true);
  else if(a==="ptSync")ptRefresh(true);
  else if(a==="ptSelectAll")ptSelectAll();
  else if(a==="ptClearSelection")ptClearSelection();
  else if(a==="ptIgnoreSelected")ptIgnoreSelected();
  else if(a==="ptBatchStart")ptBatchStart();
  else if(a==="ptBatchStop")ptBatchStop();
  else if(a==="ptCals")ptCalendarsSheet();
  else if(a==="ptPlaceDelete")ptRemovePlace(v);
  else if(a==="ptGeoPick")ptGeoPick(Number(b.dataset.i));
  else if(a==="ptPlaceNew")ptPlaceForm(null);
  else if(a==="ptPlaceEdit")ptPlaceForm(ptPlaceById(v));
  else if(a==="ptTrip"){const ev=PT.suggestions.find(x=>x.key===v);if(ev)ptTripForm(ev);}
   else if(a==="ptOpenAgenda")ptOpenAgenda(v);
   else if(a==="ptBackToTrip")ptBackToTrip();
  else if(a==="ptCalc")ptCalculate();
  else if(a==="ptSaveDestination")ptSaveDestination();
  else if(a==="ptManualShow")ptShowManual();
  else if(a==="ptManualApply")ptManualApply();
  else if(a==="ptEdit")ptEditSheet(v);
  else if(a==="ptDelete")ptDelete(v);
  else if(a==="ptExport")ptExport();
  else if(a==="ptIgnore")ptIgnore(v);
  else if(a==="ptIgnoreOuting")ptIgnoreOuting(v);
  else if(a==="ptIgnoreMotif")ptIgnoreMotif(v);
  else if(a==="ptRestore")ptRestoreIgnored(b.dataset.c,b.dataset.fp);
  else if(a==="ptRestoreRule")ptRestoreRule(b.dataset.motif);
  else if(a==="ptUsePlace"){
    const place=ptPlaceById(b.dataset.place);
    const form=b.closest('form[data-form="event"]');
    if(place&&form){
      const loc=form.querySelector('[name="place"]');
      if(loc){loc.value=place.address;loc.dispatchEvent(new Event("input",{bubbles:true}));}
    }
  }
});
document.addEventListener("change",e=>{
  if(e.target.matches("[data-pt-month]")){ptChangeMonth(e.target.value);return;}
  if(e.target.matches("[data-pt-select]")){
    const k=e.target.dataset.ptSelect;
    const entry=ptSelectedTrips().find(x=>x.event.key===k);
    if(entry){if(e.target.checked)PT.selected.add(k);else PT.selected.delete(k);ptRenderSelectionNow();}
    return;
  }
  if(e.target.matches("[data-pt-child]")){
    PT.child=e.target.value;PT.selected.clear();
    ptRenderSelectionNow();
  }
  const trip=e.target.closest('form[data-form="ptTrip"]');
  if(trip){PT.calculated=null;ptUpdateTripFields(trip);ptAutoCalc(500);
    // « Autre adresse » choisie : montrer tout de suite la case à remplir (elle apparaissait sous la barre du bas).
    const map={origin:"origin_text",destination:"destination_text",return_to:"return_text"};
    const target=map[e.target.name];
    if(target&&e.target.value==="other"){
      const inp=trip.querySelector('[name="'+target+'"]');
      if(inp){setTimeout(()=>{try{inp.scrollIntoView({block:"center",behavior:"smooth"});inp.focus({preventScroll:true});}catch(_){}},60);}
    }
  }
});
document.addEventListener("input",e=>{
  if(e.target.matches("[data-pt-geo]")){
    // toute modification du texte annule le lieu précédemment choisi
    const f=e.target.form;
    if(f){["geo_lon","geo_lat","geo_label"].forEach(n=>{if(f.elements[n])f.elements[n].value="";});
      const st=f.querySelector("[data-pt-geo-status]");if(st)st.textContent="Choisissez une proposition dans la liste pour être sûr du lieu.";}
    clearTimeout(ptGeoTimer);ptGeoTimer=setTimeout(()=>ptGeoSuggest(e.target),300);
  }
  if(e.target.matches('form[data-form="ptPlace"] [name="label"]'))e.target.dataset.auto="";
  if(e.target.closest('form[data-form="ptTrip"]'))PT.calculated=null;
});
document.addEventListener("submit",async e=>{
  const f=e.target.closest('form[data-form^="pt"]');if(!f)return;e.preventDefault();
  if(f.dataset.form==="ptPlace")await ptSavePlace(f);
  else if(f.dataset.form==="ptTrip")await ptSaveTrip(f);
  else if(f.dataset.form==="ptEdit")await ptEditSave(f);
  else if(f.dataset.form==="ptCals")await ptSaveCalendars(f);
});
