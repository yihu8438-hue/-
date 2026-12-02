
/**
 * 达人信息智能录入系统 - 手机/电脑共享版
 * 普通访问者：识别、编辑、复制、导出
 * 管理员：输入密码后才允许同步飞书
 *
 * Cloudflare Secrets：
 * OWNER_SYNC_PASSWORD
 * FEISHU_APP_ID
 * FEISHU_APP_SECRET
 * FEISHU_APP_TOKEN
 * FEISHU_TABLE_ID
 */

const FIELDS = ["达人名称","达人ID","UID","合作码","收件人","手机号码","收货地址"];
const FEISHU_FIELDS = ["达人名称","达人ID","UID","合作码","月结算GMV","商品","寄样数量","收件人","手机号码","收货地址","订单号"];

const SESSION_SECONDS = 12 * 60 * 60;

const PROVINCES = [
  "北京市","天津市","上海市","重庆市","河北省","山西省","辽宁省","吉林省","黑龙江省",
  "江苏省","浙江省","安徽省","福建省","江西省","山东省","河南省","湖北省","湖南省",
  "广东省","海南省","四川省","贵州省","云南省","陕西省","甘肃省","青海省","台湾省",
  "内蒙古自治区","广西壮族自治区","西藏自治区","宁夏回族自治区","新疆维吾尔自治区",
  "香港特别行政区","澳门特别行政区"
];

const CITY_START = /(北京市|天津市|上海市|重庆市|广州市|深圳市|成都市|杭州市|南京市|武汉市|西安市|苏州市|东莞市|佛山市|郑州市|长沙市|合肥市|福州市|厦门市|济南市|青岛市|南宁市|昆明市|贵阳市|沈阳市|大连市|哈尔滨市|长春市|石家庄市|南昌市|太原市|兰州市|乌鲁木齐市|呼和浩特市|海口市|三亚市)/;
const PHONE_RE = /(?<!\d)1\d{10}(?!\d)/g;

function cleanLine(s) {
  return String(s || "").replace(/[，,；;]+$/g,"").trim();
}
function isPhone(s) {
  return /^1\d{10}$/.test(String(s).replace(/\D/g,""));
}
function isAddress(s) {
  const t = String(s || "");
  return PROVINCES.some(p=>t.includes(p)) || CITY_START.test(t) ||
    /(省|自治区|特别行政区).*(市|州|盟|县|区|镇|乡|街|路|道|号|小区|大厦|园区)/.test(t) ||
    /(市|州|盟|县|区|镇|乡|街道).*(路|街|巷|号|栋|幢|单元|室|小区|村|社区)/.test(t);
}
function extractPhone(text) {
  return (String(text).match(PHONE_RE)||[])[0] || "";
}
function stripPhone(text) {
  return String(text).replace(PHONE_RE," ").replace(/\s+/g," ").trim();
}
function labelValue(line, labels) {
  for (const label of labels) {
    const re = new RegExp("^\\s*"+label+"\\s*[:：=]?\\s*(.*)$","i");
    const m = line.match(re);
    if (m) return {matched:true,value:(m[1]||"").trim()};
  }
  return {matched:false,value:""};
}
function looksLikePlatformId(s) {
  return /^\d{6,25}$/.test(String(s).replace(/\s/g,""));
}
function newRecord() {
  return {"达人名称":"","达人ID":"","UID":"","合作码":"","收件人":"","手机号码":"","收货地址":""};
}

function parseRecords(input) {
  const lines = String(input||"").replace(/\r/g,"\n").split("\n").map(cleanLine);
  const records = [];
  let rec = newRecord(), hasContent = false, uncertain = [];

  const push = () => {
    if (hasContent || Object.values(rec).some(Boolean)) {
      rec._uncertain = uncertain;
      records.push(rec);
    }
    rec = newRecord(); hasContent = false; uncertain = [];
  };

  const assignId = (kind,value) => {
    if (!value) return;
    const key = kind==="douyin" ? "达人ID" : kind==="uid" ? "UID" : "合作码";
    if (!rec[key]) rec[key] = value;
    else uncertain.push("重复的"+key+"："+value);
    hasContent = true;
  };

  for (let original of lines) {
    if (!original) {
      if (rec["收货地址"] || (rec["收件人"]&&rec["手机号码"])) push();
      continue;
    }

    let m = labelValue(original,["达人ID","抖音号","抖音ID","抖音账号","douyin"]);
    if (m.matched) { assignId("douyin",m.value); continue; }

    m = labelValue(original,["UID","USERID","用户ID","用户编号"]);
    if (m.matched) { assignId("uid",m.value); continue; }

    m = labelValue(original,["合作码","合作编号","星图码","巨量星图码"]);
    if (m.matched) { assignId("code",m.value); continue; }

    m = labelValue(original,["达人名称","达人昵称","抖音昵称","昵称","账号名称"]);
    if (m.matched) {
      if (m.value&&!rec["达人名称"]) rec["达人名称"]=m.value;
      hasContent=true; continue;
    }

    m = labelValue(original,["收件人","收货人","姓名","联系人"]);
    if (m.matched) {
      if (m.value&&!rec["收件人"]) rec["收件人"]=m.value;
      hasContent=true;
      original=m.value;
      if (!extractPhone(original)) continue;
    } else {
      m = labelValue(original,["手机号码","收件电话","收货电话","联系电话","手机号","手机","电话"]);
      if (m.matched) {
        const p=extractPhone(m.value);
        if (p&&!rec["手机号码"]) rec["手机号码"]=p;
        const rest=stripPhone(m.value);
        if (rest&&!rec["收件人"]) rec["收件人"]=rest;
        hasContent=true; continue;
      }

      m = labelValue(original,["收货地址","收件地址","地址"]);
      if (m.matched) {
        if (m.value) rec["收货地址"]=[rec["收货地址"],m.value].filter(Boolean).join(" ");
        hasContent=true; continue;
      }
    }

    const phone=extractPhone(original);
    if (phone) {
      if (!rec["手机号码"]) rec["手机号码"]=phone;
      const rest=stripPhone(original);
      if (rest) {
        if (isAddress(rest)) rec["收货地址"]=[rec["收货地址"],rest].filter(Boolean).join(" ");
        else if (!rec["收件人"]) rec["收件人"]=rest.replace(/^[,，\s]+|[,，\s]+$/g,"");
      }
      hasContent=true; continue;
    }

    if (isAddress(original)) {
      rec["收货地址"]=[rec["收货地址"],original].filter(Boolean).join(" ");
      hasContent=true; continue;
    }

    const compact=original.replace(/\s/g,"");
    if (looksLikePlatformId(compact)) {
      if (!rec["达人ID"]) assignId("douyin",compact);
      else if (!rec["UID"]) assignId("uid",compact);
      else if (!rec["合作码"]) assignId("code",compact);
      else uncertain.push("无法确定用途的数字："+compact);
      continue;
    }

    if (!rec["达人名称"]) {
      rec["达人名称"]=original; hasContent=true; continue;
    }
    if (!rec["收件人"]&&(rec["达人ID"]||rec["UID"]||rec["合作码"])) {
      rec["收件人"]=original; hasContent=true; continue;
    }
    uncertain.push("待确认内容："+original);
  }

  push();
  return records.map((r,i)=>({...r,_index:i+1}));
}

/* ---------- 管理员登录与服务器端身份验证 ---------- */

function base64url(bytes) {
  let binary="";
  for (const b of bytes) binary+=String.fromCharCode(b);
  return btoa(binary).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}

function fromBase64url(s) {
  const b64=s.replace(/-/g,"+").replace(/_/g,"/");
  const binary=atob(b64+"=".repeat((4-b64.length%4)%4));
  return Uint8Array.from(binary,c=>c.charCodeAt(0));
}

async function signSession(timestamp,password) {
  const key=await crypto.subtle.importKey(
    "raw",new TextEncoder().encode(password),
    {name:"HMAC",hash:"SHA-256"},false,["sign"]
  );
  const signature=await crypto.subtle.sign(
    "HMAC",key,new TextEncoder().encode("owner-session:"+timestamp)
  );
  return base64url(new Uint8Array(signature));
}

async function makeSession(password) {
  const timestamp=String(Date.now());
  return timestamp+"."+await signSession(timestamp,password);
}

async function verifySession(request,env) {
  const password=env.OWNER_SYNC_PASSWORD;
  if (!password) return false;

  const cookie=request.headers.get("Cookie")||"";
  const match=cookie.match(/(?:^|;\s*)owner_session=([^;]+)/);
  if (!match) return false;

  try {
    const parts=decodeURIComponent(match[1]).split(".");
    if (parts.length!==2) return false;

    const [timestamp,signature]=parts;
    const issued=Number(timestamp);
    if (!Number.isFinite(issued)) return false;
    if (Date.now()-issued>SESSION_SECONDS*1000 || issued>Date.now()+60000) return false;

    const expected=await signSession(timestamp,password);
    if (signature.length!==expected.length) return false;

    let diff=0;
    for (let i=0;i<signature.length;i++) {
      diff|=signature.charCodeAt(i)^expected.charCodeAt(i);
    }
    return diff===0;
  } catch {
    return false;
  }
}

function sessionCookie(value,maxAge=SESSION_SECONDS) {
  return "owner_session="+encodeURIComponent(value)+
    "; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age="+maxAge;
}

function isSameOrigin(request) {
  const origin=request.headers.get("Origin");
  if (!origin) return true;
  return origin===new URL(request.url).origin;
}

/* ---------- 页面 ---------- */

function html() {
return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<meta name="theme-color" content="#10101b">
<title>达人信息智能录入系统</title>
<style>
:root{color-scheme:dark;--bg:#10101b;--panel:#19192a;--line:#30304a;--muted:#a6a6bf;--accent:#a78bfa;--text:#f5f3ff}
*{box-sizing:border-box}
body{margin:0;background:radial-gradient(circle at 15% 0,#292044 0,transparent 36%),var(--bg);color:var(--text);font:15px/1.6 system-ui,-apple-system,"Microsoft YaHei",sans-serif}
main{max-width:1440px;margin:auto;padding:32px 22px 60px}
.top{display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap}
.eyebrow{color:var(--accent);letter-spacing:2px;font-size:12px;font-weight:700}
h1{font-size:clamp(25px,4vw,36px);margin:5px 0}
.sub{color:var(--muted);margin:0 0 24px}
.panel{background:rgba(25,25,42,.94);border:1px solid var(--line);border-radius:18px;padding:20px;margin:18px 0;box-shadow:0 18px 50px #0003}
label{display:block;font-weight:650;margin-bottom:9px}
textarea{width:100%;min-height:220px;resize:vertical;background:#10101b;color:var(--text);border:1px solid var(--line);border-radius:12px;padding:15px;font:14px/1.7 ui-monospace,monospace;outline:none}
textarea:focus,input:focus{border-color:var(--accent)}
.actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:14px}
button{border:1px solid var(--line);border-radius:10px;padding:11px 16px;background:#29283e;color:var(--text);font-weight:700;cursor:pointer;min-height:42px}
button.primary{background:linear-gradient(120deg,#8b5cf6,#6d5bd0);border:0}
button:disabled{opacity:.5;cursor:wait}
.hint{color:var(--muted);font-size:13px;margin-top:10px}
.toolbar{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
.toggle{display:flex;align-items:center;gap:8px;color:var(--muted);font-size:13px}
.toggle input{accent-color:var(--accent)}
.tablewrap{overflow:auto;border:1px solid var(--line);border-radius:12px;max-width:100%;-webkit-overflow-scrolling:touch}
table{border-collapse:collapse;width:100%;min-width:980px}
th,td{padding:10px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
th{background:#222137;color:#d9d2ff;font-size:13px;position:sticky;top:0}
td input{width:100%;min-width:110px;background:#10101b;border:1px solid #37364f;border-radius:7px;color:var(--text);padding:9px;font:14px system-ui}
.uncertain{color:#fbbf24;font-size:12px;max-width:230px}
.status{color:var(--muted);font-size:13px;margin:12px 0;overflow-wrap:anywhere}
.pill{display:inline-block;border:1px solid #4b426c;color:#c4b5fd;padding:3px 9px;border-radius:20px;font-size:12px}
.ownerbox{border:1px solid #514276;background:#211c35;border-radius:12px;padding:14px;margin-top:16px}
.ownerrow{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.ownerrow input{flex:1;min-width:180px;background:#10101b;border:1px solid var(--line);border-radius:9px;padding:11px;color:white;font-size:15px}
#ownerArea{display:none}
#sync{display:none}
#logout{display:none}
@media(max-width:650px){
 main{padding:18px 12px 36px}
 .panel{padding:14px;margin:12px 0;border-radius:14px}
 h1{font-size:25px}
 textarea{min-height:180px;font-size:14px}
 .actions{display:grid;grid-template-columns:1fr}
 .actions button{width:100%}
 .toolbar{align-items:flex-start}
 .ownerrow{display:grid;grid-template-columns:1fr}
 .ownerrow input,.ownerrow button{width:100%}
 .sub{font-size:13px}
}
</style>
</head>
<body>
<main>
<div class="top">
 <div><div class="eyebrow">CREATOR DATA WORKSPACE</div><h1>达人信息智能录入系统</h1><p class="sub">粘贴达人资料 · 自动识别七项 · 对应飞书十一列</p></div>
 <span class="pill">手机 / 电脑通用版</span>
</div>

<section class="panel">
 <label for="source">粘贴达人资料</label>
 <textarea id="source" placeholder="例如：
小星星妈
抖音号：1234567890
UID：98765432100
合作码：123456789012
测试用户 13800000000
广东省广州市天河区测试路1号"></textarea>
 <div class="actions">
  <button class="primary" id="parse">✦ 开始智能识别</button>
  <button id="clear">清空内容</button>
  <button id="sample">填入测试资料</button>
 </div>
 <div class="hint">识别规则：地址特征优先归入收货地址；11 位且以 1 开头的数字优先识别为手机号。无法确定的内容会提示核对。</div>
</section>

<section class="panel">
 <div class="toolbar">
  <div><strong>识别预览</strong> <span class="pill" id="count">0 条达人</span></div>
  <label class="toggle"><input type="checkbox" id="privacy" checked> 隐私遮挡（默认开启）</label>
 </div>
 <div class="status" id="status">请先粘贴资料并点击开始智能识别。表格内容可逐格修改。</div>
 <div class="actions"><button id="copyAll">复制全部（横向粘贴到飞书/Excel）</button></div>
 <div class="hint">每位达人占一行，按飞书「待寄样」十一列顺序排列。GMV、商品、寄样数量、订单号自动留空。</div>
 <div class="tablewrap">
  <table>
   <thead><tr><th>#</th>${FIELDS.map(x=>`<th>${x}</th>`).join("")}<th>待核对提示</th><th>操作</th></tr></thead>
   <tbody id="rows"><tr><td colspan="10" style="color:#aaa;text-align:center;padding:30px">暂无识别结果</td></tr></tbody>
  </table>
 </div>

 <div id="ownerArea" class="ownerbox">
  <strong>管理员同步权限</strong>
  <div class="hint">已验证管理员身份，可以将核对后的资料同步到你的飞书表格。</div>
  <div class="actions">
   <button class="primary" id="sync">同步到我的飞书多维表格</button>
   <button id="logout">退出管理员</button>
  </div>
 </div>

 <div id="loginArea" class="ownerbox">
  <strong>管理员入口</strong>
  <div class="hint">普通使用者不需要登录。只有管理员登录后才能同步飞书。</div>
  <div class="ownerrow">
   <input id="ownerPassword" type="password" autocomplete="current-password" placeholder="输入管理员密码">
   <button class="primary" id="login">管理员登录</button>
  </div>
  <div class="status" id="loginStatus"></div>
 </div>

 <div class="actions"><button id="export">导出 CSV</button></div>
 <div class="hint">所有访问者均可识别、编辑、复制和导出。飞书同步仅限管理员账号。</div>
</section>
</main>

<script>
const FIELDS=${JSON.stringify(FIELDS)};
const FEISHU_FIELDS=${JSON.stringify(FEISHU_FIELDS)};
let records=[];
let isOwner=false;
const $=id=>document.getElementById(id);

function esc(s){
 return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function mask(v,key){
 if(!v)return "";
 if(key==="手机号码")return v.replace(/(\\d{3})\\d{4}(\\d{4})/,"$1****$2");
 if(key==="收货地址")return v.length>8?v.slice(0,5)+"****"+v.slice(-3):"****";
 return v;
}
function cleanCell(v){return String(v??"").replace(/[\\t\\r\\n]+/g," ").trim();}
function rowForFeishu(r){return FEISHU_FIELDS.map(k=>cleanCell(r[k]||""));}

async function copyText(text){
 try{
  if(navigator.clipboard&&window.isSecureContext){
   await navigator.clipboard.writeText(text);return true;
  }
 }catch(e){}
 const ta=document.createElement("textarea");
 ta.value=text;ta.style.position="fixed";ta.style.opacity="0";
 document.body.appendChild(ta);ta.select();
 let ok=false;
 try{ok=document.execCommand("copy");}catch(e){}
 ta.remove();
 if(!ok)throw new Error("浏览器未允许复制，请检查剪贴板权限");
 return true;
}

function updateOwnerUI(){
 $("ownerArea").style.display=isOwner?"block":"none";
 $("loginArea").style.display=isOwner?"none":"block";
 $("sync").style.display=isOwner?"inline-block":"none";
 $("logout").style.display=isOwner?"inline-block":"none";
}

async function checkOwner(){
 try{
  const r=await fetch("/api/me",{credentials:"same-origin"});
  const d=await r.json();
  isOwner=!!(r.ok&&d.owner);
 }catch(e){isOwner=false;}
 updateOwnerUI();
}

function render(){
 $("count").textContent=records.length+" 条达人";
 const body=$("rows");
 if(!records.length){
  body.innerHTML='<tr><td colspan="10" style="text-align:center;padding:30px">暂无识别结果</td></tr>';
  return;
 }
 body.innerHTML=records.map((r,i)=>
  '<tr><td>'+(i+1)+'</td>'+
  FIELDS.map(k=>{
   const shown=$("privacy").checked?mask(r[k],k):r[k];
   return '<td><input data-i="'+i+'" data-k="'+esc(k)+'" value="'+esc(shown)+'" aria-label="'+esc(k)+'"></td>';
  }).join("")+
  '<td class="uncertain">'+(r._uncertain||[]).map(esc).join("<br>")+'</td>'+
  '<td><button type="button" data-copy-row="'+i+'">复制本行</button></td></tr>'
 ).join("");

 body.querySelectorAll("input").forEach(el=>{
  const i=+el.dataset.i,k=el.dataset.k;
  if($("privacy").checked&&(k==="手机号码"||k==="收货地址")){
   el.addEventListener("focus",()=>{el.value=records[i][k]||"";});
   el.addEventListener("blur",()=>{records[i][k]=el.value;render();});
  }
  el.addEventListener("change",()=>{records[i][k]=el.value;});
 });
 body.querySelectorAll("[data-copy-row]").forEach(btn=>{
  btn.addEventListener("click",async()=>{
   try{
    await copyText(rowForFeishu(records[+btn.dataset.copyRow]).join("\\t"));
    $("status").textContent="已复制这一位达人：横向 11 列，可直接粘贴到飞书「待寄样」对应行。";
   }catch(e){$("status").textContent="复制失败："+e.message;}
  });
 });
}

$("parse").onclick=async()=>{
 const btn=$("parse");btn.disabled=true;$("status").textContent="正在识别…";
 try{
  const res=await fetch("/api/parse",{
   method:"POST",headers:{"content-type":"application/json"},
   body:JSON.stringify({text:$("source").value})
  });
  const data=await res.json();
  if(!res.ok)throw Error(data.error||"识别失败");
  records=data.records||[];render();
  $("status").textContent="识别完成。请逐格核对，尤其是收件人和地址。";
 }catch(e){$("status").textContent="识别失败："+e.message;}
 finally{btn.disabled=false;}
};

$("clear").onclick=()=>{
 $("source").value="";records=[];render();$("status").textContent="已清空。";
};
$("sample").onclick=()=>{
 $("source").value="小星星妈\n抖音号：1234567890\nUID：98765432100\n合作码：123456789012\n\n测试用户 13800000000\n广东省广州市天河区测试路1号";
};
$("privacy").onchange=render;

$("copyAll").onclick=async()=>{
 if(!records.length){$("status").textContent="请先识别资料，再复制。";return;}
 try{
  const tsv=records.map(r=>rowForFeishu(r).join("\\t")).join("\\n");
  await copyText(tsv);
  $("status").textContent="已复制 "+records.length+" 条达人；每人一行、横向 11 列。";
 }catch(e){$("status").textContent="复制失败："+e.message;}
};

$("login").onclick=async()=>{
 const btn=$("login");
 const password=$("ownerPassword").value;
 if(!password){$("loginStatus").textContent="请先输入管理员密码。";return;}
 btn.disabled=true;$("loginStatus").textContent="正在验证…";
 try{
  const r=await fetch("/api/login",{
   method:"POST",credentials:"same-origin",
   headers:{"content-type":"application/json"},
   body:JSON.stringify({password})
  });
  const d=await r.json();
  if(!r.ok)throw Error(d.error||"登录失败");
  $("ownerPassword").value="";
  isOwner=true;updateOwnerUI();
  $("loginStatus").textContent="";
  $("status").textContent="管理员身份验证成功，现在可以同步飞书。";
 }catch(e){$("loginStatus").textContent=e.message;}
 finally{btn.disabled=false;}
};

$("ownerPassword").addEventListener("keydown",e=>{
 if(e.key==="Enter")$("login").click();
});

$("logout").onclick=async()=>{
 try{await fetch("/api/logout",{method:"POST",credentials:"same-origin"});}catch(e){}
 isOwner=false;updateOwnerUI();
 $("status").textContent="已退出管理员身份。";
};

$("sync").onclick=async()=>{
 if(!isOwner){$("status").textContent="请先登录管理员账号。";return;}
 if(!records.length){alert("请先识别资料");return;}
 if(!confirm("确认将当前预览中的 "+records.length+" 条资料同步到你的飞书表格？"))return;
 const btn=$("sync");btn.disabled=true;$("status").textContent="正在同步飞书…";
 try{
  const res=await fetch("/api/sync",{
   method:"POST",credentials:"same-origin",
   headers:{"content-type":"application/json"},
   body:JSON.stringify({
    records:records.map(r=>Object.fromEntries(FIELDS.map(k=>[k,r[k]||""])))
   })
  });
  const data=await res.json();
  if(res.status===401){isOwner=false;updateOwnerUI();throw Error("管理员登录已过期，请重新登录。");}
  if(!res.ok)throw Error(data.error||"同步失败");
  $("status").textContent="同步完成，成功写入 "+data.created+" 条记录。";
 }catch(e){$("status").textContent="同步失败："+e.message;}
 finally{btn.disabled=false;}
};

$("export").onclick=()=>{
 if(!records.length){$("status").textContent="请先识别资料，再导出。";return;}
 const rows=[FEISHU_FIELDS,...records.map(r=>rowForFeishu(r))];
 const csv="\\ufeff"+rows.map(row=>row.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(",")).join("\\r\\n");
 const a=document.createElement("a");
 const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
 a.href=url;a.download="达人信息识别结果.csv";a.click();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
};

checkOwner();
</script>
</body>
</html>`;
}

/* ---------- 飞书同步 ---------- */

async function getTenantToken(env) {
 if(!env.FEISHU_APP_ID||!env.FEISHU_APP_SECRET)
  throw new Error("缺少 FEISHU_APP_ID 或 FEISHU_APP_SECRET");

 const r=await fetch("https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal",{
  method:"POST",
  headers:{"content-type":"application/json"},
  body:JSON.stringify({app_id:env.FEISHU_APP_ID,app_secret:env.FEISHU_APP_SECRET})
 });
 const d=await r.json();
 if(!r.ok||d.code!==0||!d.tenant_access_token)
  throw new Error("获取飞书访问令牌失败："+(d.msg||r.status));
 return d.tenant_access_token;
}

async function syncFeishu(env,records) {
 if(!env.FEISHU_APP_TOKEN||!env.FEISHU_TABLE_ID)
  throw new Error("缺少 FEISHU_APP_TOKEN 或 FEISHU_TABLE_ID");

 const token=await getTenantToken(env);
 let created=0;
 const recognized=new Set(FIELDS);

 for(let i=0;i<records.length;i+=500) {
  const batch=records.slice(i,i+500).map(record=>({
   fields:Object.fromEntries(
    FEISHU_FIELDS.map(k=>[k,recognized.has(k)?String(record[k]||"").trim():""])
   )
  }));

  const r=await fetch(
   "https://open.feishu.cn/open-apis/bitable/v1/apps/"+
   encodeURIComponent(env.FEISHU_APP_TOKEN)+"/tables/"+
   encodeURIComponent(env.FEISHU_TABLE_ID)+"/records/batch_create",
   {
    method:"POST",
    headers:{"authorization":"Bearer "+token,"content-type":"application/json"},
    body:JSON.stringify({records:batch})
   }
  );

  const d=await r.json();
  if(!r.ok||d.code!==0)
   throw new Error("飞书写入失败（"+(d.code??r.status)+"）："+(d.msg||"请检查飞书权限和表格配置"));

  created+=(d.data&&d.data.records?d.data.records.length:batch.length);
 }
 return created;
}

/* ---------- Worker 路由 ---------- */

export default {
 async fetch(request,env) {
  const url=new URL(request.url);

  try {
   if(request.method==="GET"&&url.pathname==="/") {
    return new Response(html(),{
     headers:{
      "content-type":"text/html;charset=utf-8",
      "cache-control":"no-store",
      "x-content-type-options":"nosniff"
     }
    });
   }

   if(request.method==="OPTIONS") {
    return new Response(null,{
     headers:{
      "access-control-allow-origin":url.origin,
      "access-control-allow-methods":"GET,POST,OPTIONS",
      "access-control-allow-headers":"content-type",
      "vary":"Origin"
     }
    });
   }

   if(request.method==="POST"&&url.pathname==="/api/parse") {
    const body=await request.json();
    return Response.json({records:parseRecords(body.text||"")});
   }

   if(request.method==="GET"&&url.pathname==="/api/me") {
    const owner=await verifySession(request,env);
    return Response.json({owner});
   }

   if(request.method==="POST"&&url.pathname==="/api/login") {
    if(!isSameOrigin(request))
     return Response.json({error:"请求来源不合法"},{status:403});

    if(!env.OWNER_SYNC_PASSWORD)
     return Response.json({error:"管理员密码尚未在 Cloudflare 设置"},{status:503});

    const body=await request.json();
    const supplied=String(body.password||"");
    if(!supplied||supplied!==env.OWNER_SYNC_PASSWORD)
     return Response.json({error:"管理员密码不正确"},{status:401});

    const session=await makeSession(env.OWNER_SYNC_PASSWORD);
    return Response.json(
     {ok:true},
     {headers:{"set-cookie":sessionCookie(session),"cache-control":"no-store"}}
    );
   }

   if(request.method==="POST"&&url.pathname==="/api/logout") {
    return Response.json(
     {ok:true},
     {headers:{"set-cookie":sessionCookie("",0),"cache-control":"no-store"}}
    );
   }

   if(request.method==="POST"&&url.pathname==="/api/sync") {
    if(!isSameOrigin(request))
     return Response.json({error:"请求来源不合法"},{status:403});

    const owner=await verifySession(request,env);
    if(!owner)
     return Response.json({error:"没有管理员权限，请先登录"},{status:401});

    const body=await request.json();
    const records=Array.isArray(body.records)?body.records:[];
    if(!records.length)
     return Response.json({error:"没有可同步的记录"},{status:400});

    const created=await syncFeishu(env,records);
    return Response.json({ok:true,created});
   }

   return new Response("Not Found",{status:404});
  } catch(e) {
   return Response.json(
    {error:e.message||"服务器处理失败"},
    {status:500,headers:{"cache-control":"no-store"}}
   );
  }
 }
};
