(()=>{
'use strict';
const cfg=window.PRINS_SUPABASE_CONFIG||{};
const gate=document.getElementById('prinsAuthGate');
const form=document.getElementById('prinsLoginForm');
const errBox=document.getElementById('prinsAuthError');
const statusBox=document.getElementById('prinsAuthStatus');
const userBox=document.getElementById('prinsUserStatus');
let client=null, activeProfile=null, ready=false, syncQueue=Promise.resolve();
const BUCKET='prins-images';
const sayError=(m='')=>{errBox.textContent=m};
const sayStatus=(m)=>{statusBox.textContent=m};
const uuid=()=>crypto.randomUUID();
const idify=()=>{['members','chapters','songs','albums','posts'].forEach(k=>(data[k]||[]).forEach(x=>{if(!x.id)x.id=uuid()}));pinterestBoards.forEach(x=>{if(!x.id)x.id=uuid()})};
const enqueue=(fn)=>{syncQueue=syncQueue.then(fn).catch(e=>{console.error('PR!NS sync error',e);alert('Não foi possível salvar no servidor: '+(e.message||e));});return syncQueue};
const canEdit=()=>['admin','editor'].includes(activeProfile?.role);
window.PRINS_CAN_EDIT=canEdit;
const requireEditor=()=>{if(!canEdit()){alert('Sua conta tem acesso somente para visualizar.');return false}return true};
const signedImage=async(path)=>{if(!path)return '';if(/^https?:\/\//i.test(path))return path;const {data:d,error}=await client.storage.from(BUCKET).createSignedUrl(path,3600);if(error){console.warn(error.message);return ''}return d.signedUrl};
const blobFromDataUrl=(url)=>{const [meta,raw]=url.split(',');const mime=(meta.match(/data:(.*?);/)||[])[1]||'image/jpeg';const bytes=Uint8Array.from(atob(raw),c=>c.charCodeAt(0));return new Blob([bytes],{type:mime})};
const storeImage=async(value,path)=>{if(!value)return null;if(value.startsWith('data:')){const blob=blobFromDataUrl(value);const ext=blob.type.split('/')[1]?.replace('jpeg','jpg')||'jpg';const objectPath=`${path}/${uuid()}.${ext}`;const {error}=await client.storage.from(BUCKET).upload(objectPath,blob,{contentType:blob.type,upsert:false});if(error)throw error;return objectPath}return value};
// Persist chapter typography together with its body in the existing chapters.content column.
// This avoids a database migration and keeps font, size and color shared across all members.
const packChapterContent=(chapter)=>{
 const meta={font:chapter.chapterFont||"Georgia, 'Times New Roman', serif",size:Math.max(12,Math.min(30,Number(chapter.chapterSize)||17)),color:/^#[0-9a-fA-F]{6}$/.test(chapter.chapterColor||'')?chapter.chapterColor:'#d6d6d6'};
 const encoded=btoa(unescape(encodeURIComponent(JSON.stringify(meta))));
 return `[[PRINS_CHAPTER_STYLE:${encoded}]]\n${chapter.body||''}`;
};
const unpackChapterContent=(content)=>{
 const match=String(content||'').match(/^\[\[PRINS_CHAPTER_STYLE:([A-Za-z0-9+/=]+)\]\]\n?/);
 if(!match)return {body:content||'',chapterFont:"Georgia, 'Times New Roman', serif",chapterSize:17,chapterColor:'#d6d6d6'};
 try{const meta=JSON.parse(decodeURIComponent(escape(atob(match[1]))));return {body:String(content).slice(match[0].length),chapterFont:meta.font||"Georgia, 'Times New Roman', serif",chapterSize:Math.max(12,Math.min(30,Number(meta.size)||17)),chapterColor:/^#[0-9a-fA-F]{6}$/.test(meta.color||'')?meta.color:'#d6d6d6'};}catch(e){console.warn('PR!NS: não foi possível ler a formatação do capítulo',e);return {body:content||'',chapterFont:"Georgia, 'Times New Roman', serif",chapterSize:17,chapterColor:'#d6d6d6'};}
};
// IDs conhecidos no servidor. Só removemos registros que estavam carregados
// do banco e foram explicitamente removidos da interface nesta sessão.
const remoteIds=Object.create(null);
const syncTable=async(table,rows)=>{
 const previous=new Set(remoteIds[table]||[]);
 const current=new Set(rows.map(x=>x.id));
 if(rows.length){const {error}=await client.from(table).upsert(rows);if(error)throw error}
 const removed=[...previous].filter(id=>!current.has(id));
 if(removed.length){const {error}=await client.from(table).delete().in('id',removed);if(error)throw error}
 remoteIds[table]=[...current];
};
const persistAll=async()=>{
 idify();
 const members=[];
 for(const m of data.members){const path=await storeImage(m.photoPath||m.photo,`members/${m.id}`);m.photoPath=path||'';const profile={emoji:m.emoji||'',pronouns:m.pronouns||'',age:m.age||'',birthday:m.birthday||''};
  members.push({id:m.id,stage_name:m.name||'Integrante',real_name:'[[PRINS_MEMBER_PROFILE]]'+JSON.stringify(profile),member_role:m.role||null,bio:m.bio||null,image_url:path||null});if(path)m.photo=await signedImage(path)}
 await syncTable('members',members);
 await syncTable('chapters',data.chapters.map(c=>({id:c.id,title:c.title||'Sem título',synopsis:c.summary||null,content:packChapterContent(c),status:'published',category:c.category||'main',member:c.member||null})));
 await syncTable('songs',data.songs.map(x=>({id:x.id,title:x.title||'Sem título',artist:x.artist||null,song_url:x.url||null,lyrics:x.note||null})));
 await syncTable('albums',data.albums.map(x=>({id:x.id,title:x.title||'Sem título',era:x.type||null,release_date:(()=>{const d=new Date(x.date);return x.date&&!Number.isNaN(d.getTime())?d.toISOString().slice(0,10):null})(),concept:x.concept||null,description:x.tracks||null})));
 await syncTable('posts',data.posts.map(x=>({id:x.id,title:x.title||'Sem título',content:x.text||null,category:'general',published:true})));
};
const persistSettings=async()=>{if(activeProfile?.role!=='admin')throw new Error('Somente a administradora pode alterar as configurações.');const {error}=await client.from('site_settings').upsert({key:'visual',value:settings,updated_at:new Date().toISOString()},{onConflict:'key'});if(error)throw error};
const loadAll=async()=>{
 const names=['members','chapters','songs','albums','posts'];
 const results=await Promise.all(names.map(t=>client.from(t).select('*').order('created_at')));
 results.forEach(r=>{if(r.error)throw r.error});
 const by=Object.fromEntries(names.map((n,i)=>[n,results[i].data||[]]));
 names.forEach(n=>{remoteIds[n]=(by[n]||[]).map(x=>x.id)});
 if(by.members.length)data.members=await Promise.all(by.members.map(async x=>{
  let profile={emoji:'',pronouns:'',age:'',birthday:''};const raw=String(x.real_name||'');
  if(raw.startsWith('[[PRINS_MEMBER_PROFILE]]')){try{profile={...profile,...JSON.parse(raw.slice('[[PRINS_MEMBER_PROFILE]]'.length))}}catch(e){console.warn('PR!NS: perfil complementar inválido',e)}}
  else if(raw&&/\p{Extended_Pictographic}/u.test(raw))profile.emoji=raw;
  return {id:x.id,name:x.stage_name,real:'',emoji:profile.emoji||'',pronouns:profile.pronouns||'',age:profile.age||'',birthday:profile.birthday||'',role:x.member_role||'',bio:x.bio||'',photoPath:x.image_url||'',photo:await signedImage(x.image_url)};
 }));
 if(by.chapters.length)data.chapters=by.chapters.map(x=>({id:x.id,title:x.title,summary:x.synopsis||'',...unpackChapterContent(x.content||''),category:x.category||'main',member:x.member||'',season:''}));
 if(by.songs.length)data.songs=by.songs.map(x=>({id:x.id,title:x.title,artist:x.artist||'',url:x.song_url||'',note:x.lyrics||''}));
 if(by.albums.length)data.albums=by.albums.map(x=>({id:x.id,title:x.title,type:x.era||'',date:x.release_date||'',concept:x.concept||'',tracks:x.description||''}));
 if(by.posts.length)data.posts=by.posts.map(x=>({id:x.id,title:x.title,date:x.created_at?new Date(x.created_at).toLocaleDateString('pt-BR'):'',text:x.content||''}));
 // Keep the existing demo starter content only for tables that are still empty.
 if(names.some(n=>by[n].length===0))await persistAll();
 const {data:setting,error:settingError}=await client.from('site_settings').select('value').eq('key','visual').maybeSingle();if(settingError)throw settingError;if(setting?.value){settings={...defaultSettings,...setting.value};if(settings.logoPath)settings.logoUrl=await signedImage(settings.logoPath);
 if(settings.headerLogoPath)settings.headerLogoUrl=await signedImage(settings.headerLogoPath);
 if(settings.bannerPath)settings.bannerUrl=await signedImage(settings.bannerPath)}
 await loadBoards();
};
const loadBoards=async()=>{
 const {data:boards,error}=await client.from('pinterest_boards').select('*').order('created_at');if(error)throw error;
 const {data:images,error:imageError}=await client.from('pinterest_images').select('*').order('sort_order');if(imageError)throw imageError;
 if(!boards.length){
  pinterestBoards=data.members.map((m,i)=>({id:null,name:m.name||`Integrante ${String(i+1).padStart(2,'0')}`,url:'',memberId:m.id,imagePaths:[],images:[]}));
  return;
 }
 const loaded=await Promise.all(boards.map(async(b,i)=>{
  const rows=(images||[]).filter(x=>x.board_id===b.id).sort((a,b)=>(a.sort_order??0)-(b.sort_order??0));
  return {id:b.id,name:data.members.find(m=>m.id===b.member_id)?.name||`Integrante ${String(i+1).padStart(2,'0')}`,url:b.pinterest_url||'',memberId:b.member_id,imagePaths:rows.map(x=>x.storage_path),images:await Promise.all(rows.map(x=>signedImage(x.storage_path)))};
 }));
 const byMember=new Map(loaded.map(b=>[b.memberId,b]));
 pinterestBoards=data.members.map((m,i)=>byMember.get(m.id)||{id:null,name:m.name||`Integrante ${String(i+1).padStart(2,'0')}`,url:'',memberId:m.id,imagePaths:[],images:[]});
};
const persistBoards=async()=>{
 if(!canEdit())throw new Error('Somente editores podem alterar os painéis.');
 for(let i=0;i<pinterestBoards.length;i++){
  const b=pinterestBoards[i],member=data.members.find(m=>m.id===b.memberId)||data.members[i];
  if(!member)continue;
  const imageList=(b.images||[]).slice(0,3);
  // Não cria registros vazios para integrantes que ainda não configuraram o Pinterest.
  if(!b.id&&!String(b.url||'').trim()&&!imageList.length)continue;
  if(!b.id)b.id=uuid();
  b.memberId=member.id;
  const {error:boardError}=await client.from('pinterest_boards').upsert({id:b.id,member_id:member.id,pinterest_url:String(b.url||'').trim()||null,updated_at:new Date().toISOString()},{onConflict:'id'});
  if(boardError)throw new Error(`Falha ao salvar o link de ${member.name}: ${boardError.message}`);
  const {data:old,error:oldError}=await client.from('pinterest_images').select('id,storage_path,sort_order').eq('board_id',b.id);
  if(oldError)throw new Error(`Falha ao consultar as fotos de ${member.name}: ${oldError.message}`);
  const rows=[];const nextPaths=[];const nextUrls=[];
  for(let j=0;j<imageList.length;j++){
   const image=imageList[j];let path=b.imagePaths?.[j]||null;
   if(image?.startsWith('data:'))path=await storeImage(image,`pinterest/${b.id}`);
   else if(!path&&image&&!/^https?:\/\//i.test(image))path=await storeImage(image,`pinterest/${b.id}`);
   else if(!path&&image&&/^https?:\/\//i.test(image))path=image;
   if(path){
    const url=await signedImage(path);
    nextPaths.push(path);nextUrls.push(url||image);
    rows.push({id:old?.find(x=>x.storage_path===path)?.id||uuid(),board_id:b.id,storage_path:path,sort_order:j});
   }
  }
  // Regrava apenas as linhas deste painel para evitar colisões na UNIQUE(board_id, sort_order).
  // Guarda as linhas antigas e tenta restaurá-las caso a inserção falhe.
  if((old||[]).length){
   const {error}=await client.from('pinterest_images').delete().eq('board_id',b.id);
   if(error)throw new Error(`Falha ao preparar as fotos de ${member.name}: ${error.message}`);
  }
  if(rows.length){
   const {error}=await client.from('pinterest_images').insert(rows);
   if(error){
    if(old?.length)await client.from('pinterest_images').insert(old.map(x=>({id:x.id,board_id:b.id,storage_path:x.storage_path,sort_order:x.sort_order})));
    throw new Error(`Falha ao gravar as fotos de ${member.name}: ${error.message}`);
   }
  }
  b.name=member.name;b.imagePaths=nextPaths;b.images=nextUrls;
 }
 // Confirma a gravação lendo novamente o que ficou no banco antes de informar sucesso.
 await loadBoards();
};
const profileFor=async(user)=>{const {data:p,error}=await client.from('profiles').select('id,display_name,role').eq('id',user.id).maybeSingle();if(error)throw error;if(!p)throw new Error('Seu perfil não foi encontrado. Peça à administradora para verificar seu convite.');return p};
const permissions=()=>{
 const admin=activeProfile?.role==='admin',editor=canEdit();
 document.body.classList.toggle('prins-can-edit',editor);
 document.querySelectorAll('[data-page="admin"]').forEach(el=>el.style.display=admin?'':'none');
 const adminButton=document.querySelector('.topright .btn:not(#prinsLogout)');if(adminButton)adminButton.style.display=admin?'':'none';
 document.querySelectorAll('.edit-only').forEach(el=>el.style.display=editor?'':'none');
 if(!admin&&page==='admin')page='home';
 userBox.textContent=`${activeProfile?.display_name||''} · ${activeProfile?.role||''}`;
};
const finishLogin=async(session)=>{
 activeProfile=await profileFor(session.user);
 await loadAll();ready=true;document.body.classList.remove('auth-locked');gate.hidden=true;permissions();applySettings();render();
};
// Replace persistence entry points: database is authoritative after authentication.
const oldSave=window.save;window.save=function(){oldSave();if(ready&&canEdit())return enqueue(persistAll);return Promise.resolve()};
const oldSavePins=window.savePinterestBoards;window.savePinterestBoards=function(){
 // Guarda apenas metadados locais; imagens em base64 ficam fora do localStorage.
 try{localStorage.setItem('prinsPinterestBoards',JSON.stringify(pinterestBoards.map(({images,...b})=>({...b,images:[]}))))}catch(e){console.warn('PR!NS: não foi possível atualizar o cache local dos painéis.',e)}
 if(ready&&canEdit())return persistBoards();
 return Promise.resolve();
};
const oldSaveSettings=window.saveSettings;window.saveSettings=function(){if(activeProfile?.role!=='admin'){alert('Somente a administradora pode alterar a aparência do site.');return}oldSaveSettings();if(ready)enqueue(persistSettings)};
const oldFormItem=window.formItem;window.formItem=function(...args){if(!requireEditor())return;return oldFormItem(...args)};
const oldEditBoard=window.editPinterestBoard;window.editPinterestBoard=function(...args){if(!requireEditor())return;return oldEditBoard(...args)};
const oldGo=window.go;window.go=function(target){if(target==='admin'&&activeProfile?.role!=='admin'){alert('Somente a administradora pode acessar as configurações.');return}return oldGo(target)};
// Upload de logotipo superior e banner pelo painel administrativo.
window.PRINS_UPLOAD_BRAND_ASSET=async(file,kind='banner')=>{
 if(activeProfile?.role!=='admin')throw new Error('Somente a administradora pode alterar a identidade visual.');
 if(!file||!/^image\/(png|jpeg|webp)$/.test(file.type))throw new Error('Escolha uma imagem PNG, JPG ou WebP.');
 const ext=file.type==='image/jpeg'?'jpg':file.type.split('/')[1];
 const path=`site/${kind}-${Date.now()}.${ext}`;
 const {error:uploadError}=await client.storage.from(BUCKET).upload(path,file,{contentType:file.type,upsert:false});
 if(uploadError)throw uploadError;
 const {data:urlData,error:urlError}=await client.storage.from(BUCKET).createSignedUrl(path,60*60*24*365);
 if(urlError)throw urlError;
 if(kind==='header-logo'){settings.headerLogoPath=path;settings.headerLogoUrl=urlData.signedUrl;}
 else {settings.bannerPath=path;settings.bannerUrl=urlData.signedUrl;}
 await persistSettings();applySettings();render();return urlData.signedUrl;
};
// Compatibilidade com a antiga função de upload.
window.PRINS_UPLOAD_LOGO=(file)=>window.PRINS_UPLOAD_BRAND_ASSET(file,'header-logo');
// Hide admin controls until role has been loaded.
if(!cfg.url||!cfg.anonKey||cfg.anonKey.includes('COLE_AQUI')){sayStatus('Configuração pendente: preencha supabase-config.js com sua chave sb_publishable_.');return}
if(!window.supabase?.createClient){sayStatus('Não foi possível carregar o Supabase JS. Verifique a conexão com a internet.');return}
client=window.supabase.createClient(cfg.url,cfg.anonKey);
// Public, non-sensitive visual copy is loaded before login so the admin can edit the login screen too.
(async()=>{try{const {data:row,error}=await client.from('site_settings').select('value').eq('key','visual').maybeSingle();if(error)throw error;if(row?.value){settings={...defaultSettings,...row.value};applySettings();}}catch(e){console.warn('PR!NS public visual settings unavailable:',e.message)}})();
document.addEventListener('change',async e=>{
 const config={
  prinsHeaderLogoUpload:{kind:'header-logo',status:'prinsHeaderLogoStatus',preview:'prinsHeaderLogoPreview',label:'logotipo superior'},
  prinsBannerUpload:{kind:'banner',status:'prinsBannerStatus',preview:'prinsBannerPreview',label:'banner'}
 };
 const item=config[e.target?.id];if(!item)return;
 const file=e.target.files?.[0];if(!file)return;
 const status=document.getElementById(item.status);
 try{status.textContent=`Enviando ${item.label}…`;const url=await window.PRINS_UPLOAD_BRAND_ASSET(file,item.kind);const preview=document.getElementById(item.preview);if(preview)preview.src=url;status.textContent=`${item.label} atualizado e salvo no Supabase.`}
 catch(error){status.textContent='Não foi possível enviar: '+error.message;}
});
form.addEventListener('submit',async e=>{e.preventDefault();sayError('');const fd=new FormData(form);const {error}=await client.auth.signInWithPassword({email:fd.get('email'),password:fd.get('password')});if(error)sayError(error.message)});
document.getElementById('prinsLogout').addEventListener('click',async()=>{ready=false;await client.auth.signOut();location.reload()});
(async()=>{try{sayStatus('Conectando ao Supabase…');const {data:{session},error}=await client.auth.getSession();if(error)throw error;if(session)await finishLogin(session);else sayStatus('Conectado. Entre com seu e-mail e senha.');client.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_IN'&&session&&!ready){setTimeout(()=>finishLogin(session).catch(e=>{sayError(e.message);client.auth.signOut()}),0)}if(event==='SIGNED_OUT'){ready=false;document.body.classList.add('auth-locked');gate.hidden=false}})}catch(e){console.error(e);sayError(e.message||'Falha ao iniciar o PR!NS');sayStatus('Não foi possível concluir a conexão.')}})();
})();

// Atualiza a visibilidade dos controles criados depois do login/render.
const priorRender=window.render;
if(typeof priorRender==='function'){
 window.render=function(...args){const result=priorRender.apply(this,args);document.body.classList.toggle('prins-can-edit',!!window.PRINS_CAN_EDIT?.());return result};
}
