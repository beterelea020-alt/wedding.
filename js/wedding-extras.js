(function(){
var W={NAMES:['Mohamed','Sara'],DATE_AR:'السبت ١١ سبتمبر ٢٠٢٧',INSTAPAY:'name@instapay',INSTAPAY_PHONE:'01XXXXXXXXX',PHOTO_EDGE:2400,PHOTO_Q:.86};
var $=function(i){return document.getElementById(i)},sb=null;
fetch('/api/supabase-config',{headers:{Accept:'application/json'}}).then(function(r){return r.json()}).then(function(c){sb=window.supabase.createClient(c.url,c.publishableKey);refreshLeft()}).catch(function(){});
var left=null;function refreshLeft(){if(!sb)return;sb.rpc('wedding_seats_left').then(function(r){left=r.data;if(left==null)return;$('seatsNote').textContent=left<=0?'الأماكن خلصت':(left<=30?'متبقي '+left+' مكان بس':'');if(left<=0&&!get('wx_ticket')){$('rsvpSend').disabled=true;$('rsvpSend').textContent='الأماكن خلصت'}else if(party>left&&left>0){party=left;$('pVal').textContent=party}})}
var tt;function toast(m){var t=$('wxToast');t.textContent=m;t.style.opacity=1;clearTimeout(tt);tt=setTimeout(function(){t.style.opacity=0},3400)}
function get(k){try{return JSON.parse(localStorage.getItem(k))}catch(e){return null}}function put(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}
var uid=function(){return crypto.randomUUID()},dig=function(s){return s.replace(/[٠-٩]/g,function(d){return '٠١٢٣٤٥٦٧٨٩'.indexOf(d)})};
function need(){if(!sb){toast('مش قادرين نتصل دلوقتي، جرّب بعد شوية');return true}}

function qr(text,px){var q=qrcode(0,'M');q.addData(text);q.make();var n=q.getModuleCount(),m=2,s=Math.max(2,Math.floor(px/(n+2*m))),c=document.createElement('canvas');c.width=c.height=s*(n+2*m);var x=c.getContext('2d');x.fillStyle='#F7F1E4';x.fillRect(0,0,c.width,c.height);x.fillStyle='#3B1A16';for(var r=0;r<n;r++)for(var k=0;k<n;k++)if(q.isDark(r,k))x.fillRect((k+m)*s,(r+m)*s,s,s);return c}
var url=function(code){return location.origin+'/?c='+code};
async function png(t){await document.fonts.ready;var Wd=900,H=1300,c=document.createElement('canvas');c.width=Wd;c.height=H;var x=c.getContext('2d');x.fillStyle='#5A2A22';x.fillRect(0,0,Wd,H);x.fillStyle='#F7F1E4';x.fillRect(36,36,Wd-72,H-72);x.strokeStyle='#B58A45';x.lineWidth=3;x.strokeRect(60,60,Wd-120,H-120);x.textAlign='center';x.fillStyle='#8A5A3C';x.font='28px Manrope';x.fillText('WEDDING TICKET',Wd/2,150);x.fillStyle='#6B2A22';x.font='110px Marcellus';x.fillText(W.NAMES[0].toUpperCase(),Wd/2,290);x.fillStyle='#B58A45';x.font='italic 60px Marcellus';x.fillText('&',Wd/2,360);x.fillStyle='#6B2A22';x.font='110px Marcellus';x.fillText(W.NAMES[1].toUpperCase(),Wd/2,480);x.fillStyle='#3B1A16';x.font='34px "Noto Kufi Arabic"';x.fillText(W.DATE_AR,Wd/2,550);x.drawImage(qr(url(t.code),520),190,600,520,520);x.font='38px "Noto Kufi Arabic"';x.fillText(t.name+' · '+t.party+' أفراد',Wd/2,1190);return new Promise(function(r){c.toBlob(r,'image/png')})}

var att=true,party=2;
function setAtt(v){att=v;$('rsvpYes').classList.toggle('on',v);$('rsvpNo').classList.toggle('on',!v);$('rsvpNo').classList.toggle('no',!v);$('partyRow').style.display=v?'flex':'none';$('rsvpSend').lastChild.textContent=v?' احجز مكاني':' ابلغ العروسين'}
$('rsvpYes').onclick=function(){setAtt(true)};$('rsvpNo').onclick=function(){setAtt(false)};
$('pMinus').onclick=function(){party=Math.max(1,party-1);$('pVal').textContent=party};$('pPlus').onclick=function(){var mx=Math.min(6,left!=null&&left>0?left:6);if(party>=mx&&left!=null&&left<6)toast('متبقي '+left+' أماكن بس');party=Math.min(mx,party+1);$('pVal').textContent=party};
function showTicket(t){$('how').style.display='none';$('rsvpForm').style.display='none';$('ticketBox').style.display='block';$('tName').textContent=t.name;$('tParty').textContent=t.party;var b=$('qrBox');b.innerHTML='';b.appendChild(qr(url(t.code),620));
  $('saveTicket').onclick=async function(){var bl=await png(t),a=document.createElement('a');a.href=URL.createObjectURL(bl);a.download='wedding-ticket.png';a.click()};
  $('shareTicket').href='https://wa.me/?text='+encodeURIComponent('تذكرة دخول الفرح 🎟️\n'+url(t.code))}
function showDeclined(){$('rsvpForm').style.display='none';$('declinedBox').style.display='block'}
$('rsvpSend').onclick=async function(){
  if($('hpot').value||need())return;
  var name=$('rsvpName').value.trim(),phone=dig($('rsvpPhone').value).replace(/\D/g,'');
  if(name.length<2)return toast('من فضلك اكتب اسمك ♡');if(phone.length<10)return toast('اكتب رقم موبايل صحيح');
  var b=$('rsvpSend');b.disabled=true;var r=await sb.rpc('wedding_submit_rsvp',{p_name:name,p_phone:phone,p_attending:att,p_party:party});b.disabled=false;
  if(r.error||!r.data)return toast('حصلت مشكلة، جرّب تاني');var d=r.data;
  if(d.error==='duplicate')return toast('الرقم ده مسجل قبل كده — افتح التذكرة من نفس الموبايل');
  if(d.error==='limited'){party=Math.max(1,d.left);$('pVal').textContent=party;refreshLeft();return toast('متبقي '+d.left+' أماكن بس — عدّلنا العدد، اضغط احجز تاني')}
  if(d.error==='full')return toast('للأسف الأماكن خلصت ♡');if(d.error==='closed')return toast('الحجز اتقفل');
  put('wx_name',name);if(d.attending){put('wx_ticket',d);showTicket(d)}else{put('wx_declined',1);showDeclined();$('gift').scrollIntoView({behavior:'smooth'})}};
var sv=get('wx_ticket');if(sv)showTicket(sv);else if(get('wx_declined'))showDeclined();
var nm=get('wx_name');if(nm)['rsvpName','giftName','phName'].forEach(function(i){$(i).value=nm});
$('rsvpName').addEventListener('change',function(e){['giftName','phName'].forEach(function(i){if(!$(i).value)$(i).value=e.target.value})});

$('ipAddr').textContent=W.INSTAPAY;$('ipPhone').textContent=W.INSTAPAY_PHONE;
document.querySelectorAll('[data-copy]').forEach(function(b){b.onclick=function(){navigator.clipboard.writeText($(b.dataset.copy).textContent).then(function(){toast('اتنسخ ✓')})}});

async function shrink(f,edge,q){try{var b=await createImageBitmap(f),k=Math.min(1,edge/Math.max(b.width,b.height)),c=document.createElement('canvas');c.width=Math.round(b.width*k);c.height=Math.round(b.height*k);c.getContext('2d').drawImage(b,0,0,c.width,c.height);return await new Promise(function(r){c.toBlob(r,'image/jpeg',q)})}catch(e){return null}}

$('giftSend').onclick=async function(){
  if(need())return;var name=$('giftName').value.trim(),f=$('giftFile').files[0];if(name.length<2)return toast('اكتب اسمك ♡');
  var b=$('giftSend');b.disabled=true;var path=null;
  if(f){var bl=await shrink(f,1600,.85);if(!bl){b.disabled=false;return toast('الصورة مش مدعومة')}path=uid()+'.jpg';var u=await sb.storage.from('wedding-receipts').upload(path,bl,{contentType:'image/jpeg'});if(u.error){b.disabled=false;return toast('الرفع فشل، جرّب تاني')}}
  var a=parseFloat(dig($('giftAmt').value)),r=await sb.from('wedding_gifts').insert({full_name:name,amount:isNaN(a)?null:a,receipt_path:path});b.disabled=false;
  if(r.error)return toast('حصلت مشكلة، جرّب تاني');$('giftForm').style.display='none';$('giftDone').style.display='block'};

var sess=uid().slice(0,8);
$('phFiles').onchange=async function(e){
  var files=[].slice.call(e.target.files);if(!files.length||need())return;var name=$('phName').value.trim();if(name.length<2){e.target.value='';return toast('اكتب اسمك الأول ♡')}
  var bar=$('phBar').firstElementChild,done=0,ok=0,i=0,items=files.map(function(f){var im=new Image();im.src=URL.createObjectURL(f);$('phGrid').appendChild(im);return im});
  async function worker(){while(i<files.length){var n=i++,bl=await shrink(files[n],W.PHOTO_EDGE,W.PHOTO_Q);
    if(bl){var p=sess+'/'+uid()+'.jpg',u=await sb.storage.from('wedding-photos').upload(p,bl,{contentType:'image/jpeg'});
      if(!u.error){var r=await sb.from('wedding_photos').insert({uploader:name,path:p,bytes:bl.size});if(!r.error){ok++;items[n].classList.add('ok')}}}
    done++;bar.style.width=(done/files.length*100)+'%';$('phCount').textContent=ok+' / '+files.length}}
  await Promise.all([worker(),worker(),worker()]);toast(ok===files.length?'وصلت كل الصور ❤️ شكرًا':'وصل '+ok+' من '+files.length+' — جرّب الباقي تاني');e.target.value=''};
})();
