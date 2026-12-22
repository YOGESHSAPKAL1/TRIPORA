import { initializeApp } from "https://www.gstatic.com/firebasejs/11.1.0/firebase-app.js";
import { getAuth, signInAnonymously, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, linkWithPopup, signOut } from "https://www.gstatic.com/firebasejs/11.1.0/firebase-auth.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/11.1.0/firebase-functions.js";
import { getDatabase, ref, get, set, update, onValue, serverTimestamp, remove, push, query, limitToLast } from "https://www.gstatic.com/firebasejs/11.1.0/firebase-database.js";

const firebaseConfig = {
  apiKey: "AIzaSyBHKrEeKpc1OXHq1mJ8SGNntcycHmL2-ms",
  authDomain: "bike-ride-safety.firebaseapp.com",
  databaseURL: "https://bike-ride-safety-default-rtdb.asia-southeast1.firebasedatabase.app/",
  projectId: "bike-ride-safety",
  appId: "1:94458871321:web:4ad3fe918e047081717488"
};

const $ = (id) => document.getElementById(id);
const SESSION_KEY = "tripora-session-v1";
const COLORS = ["#f0a23b", "#3998f5", "#a477f2", "#2cbd86", "#ed6c55", "#e2c94f", "#35b9c7", "#e879b5", "#91bd54", "#8b9cf0"];
const state = { user:null, code:"", name:"", leaderUid:"", isLeader:false, watchId:null, map:null, markers:new Map(), unsubscribe:null, chatUnsubscribe:null, sosUnsubscribe:null, lastAlert:false, selectedUid:null, latestRiders:{}, chatOpen:false, unread:0, seenChatIds:new Set(), lastGpsWrite:0, lastChatAt:0, routeUnsubscribe:null, routeLayer:null, routeAlternativeLayers:[], routePickMode:null, routeStartMarker:null, routeDestinationMarker:null, expensesUnsubscribe:null, tripUnsubscribe:null, tripName:"", tripDescription:"", tileLayer:null, adminUser:null };
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getDatabase(app);
const functions = getFunctions(app);

function setStatus(text){ $("connection").textContent = text; }
function cleanCode(v){ return v.trim().toUpperCase().replace(/[^A-Z0-9-]/g,"").slice(0,20); }
function distanceMeters(a,b){
  const rad=n=>n*Math.PI/180,R=6371000,dLat=rad(b.lat-a.lat),dLng=rad(b.lng-a.lng);
  const x=Math.sin(dLat/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLng/2)**2;
  return 2*R*Math.asin(Math.sqrt(x));
}
function colorFor(uid){let hash=0;for(let i=0;i<uid.length;i++)hash=(hash*31+uid.charCodeAt(i))|0;return COLORS[Math.abs(hash)%COLORS.length];}
function safeText(value){return String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function formatTime(value){if(!value)return "just now";const d=new Date(value);return d.toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"});}
function saveSession(){localStorage.setItem(SESSION_KEY,JSON.stringify({code:state.code,name:state.name,leaderUid:state.leaderUid,isLeader:state.isLeader}));}
function clearSession(){localStorage.removeItem(SESSION_KEY);}

function initMap(){
  if(state.map)return;
  state.map=L.map("map",{zoomControl:true}).setView([19.076,72.8777],10);
  applyMapStyle(localStorage.getItem("tripora-map-style")||"dark");
  state.map.on("click",event=>{
    if(!state.isLeader||!state.routePickMode)return;
    const point={lat:event.latlng.lat,lng:event.latlng.lng};
    setRoutePoint(state.routePickMode,point,true);
    state.routePickMode=null;updateRoutePickButtons();
  });
}

const MAP_STYLES={
  dark:{url:"https://tile.openstreetmap.org/{z}/{x}/{y}.png",options:{maxZoom:19,attribution:'© OpenStreetMap contributors'}},
  light:{url:"https://tile.openstreetmap.org/{z}/{x}/{y}.png",options:{maxZoom:19,attribution:'© OpenStreetMap contributors'}},
  satellite:{url:"https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",options:{maxZoom:19,attribution:'Tiles © Esri and partners'}},
  terrain:{url:"https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png",options:{maxZoom:17,attribution:'Map data © OpenStreetMap contributors, SRTM | Map style © OpenTopoMap'}}
};
function applyMapStyle(style){
  if(!state.map)return;const config=MAP_STYLES[style]||MAP_STYLES.dark;
  if(state.tileLayer)state.map.removeLayer(state.tileLayer);
  state.tileLayer=L.tileLayer(config.url,config.options).addTo(state.map);
  localStorage.setItem("tripora-map-style",style);const select=$("mapStyle");if(select)select.value=style;
}

function markerFor(uid,rider){
  if(typeof rider.lat!=="number"||typeof rider.lng!=="number")return;
  const color=colorFor(uid),name=rider.name||"Rider",isLeader=uid===state.leaderUid;
  const html=`<div class="pin-wrap"><div class="pin-dot" style="background:${color}"><span>${isLeader?"★":"●"}</span></div><div class="pin-label">${safeText(name)}${isLeader?" · Leader":""}</div></div>`;
  const icon=L.divIcon({className:"rider-pin",html,iconSize:[90,52],iconAnchor:[14,25],popupAnchor:[0,-24]});
  const popup=`<strong>${safeText(name)}${isLeader?" · Leader":""}</strong><br>${safeText(rider.bike||"Bike not specified")}<br><small>GPS accuracy: ±${Math.round(rider.accuracy||0)} m</small>`;
  if(state.markers.has(uid))state.markers.get(uid).setLatLng([rider.lat,rider.lng]).setIcon(icon).setPopupContent(popup);
  else state.markers.set(uid,L.marker([rider.lat,rider.lng],{icon}).addTo(state.map).bindPopup(popup));
}
function locateRider(uid){
  const rider=state.latestRiders[uid];if(!rider||typeof rider.lat!=="number")return;
  state.selectedUid=uid;
  state.map.flyTo([rider.lat,rider.lng],Math.max(state.map.getZoom(),15),{duration:.7});
  const marker=state.markers.get(uid);if(marker)marker.openPopup();
  renderRiderList();
}
function showAlert(message){
  $("alertBox").textContent=message;$("alertBox").classList.remove("hidden");
  if("vibrate" in navigator)navigator.vibrate([250,120,250]);
  if("Notification" in window && Notification.permission==="granted")new Notification("Tripora",{body:message});
}
function clearAlert(){$("alertBox").classList.add("hidden");$("alertBox").textContent="";}

function activateRide(){
  $("setup").classList.add("hidden");$("ridePanel").classList.remove("hidden");
  $("rideTitle").textContent=`Ride ${state.code}`;
  $("roleText").textContent=state.isLeader?"★ You are the Leader":"Following the Leader";
  $("chatGroupLabel").textContent=`Ride ${state.code}`;
  setStatus("Connected");$("routeLeaderTools").classList.toggle("hidden",!state.isLeader);initMap();setTimeout(()=>state.map.invalidateSize(),180);
  listenToRiders();listenToChat();listenToSos();listenToRoute();listenToTrip();listenToExpenses();startGps();
}

async function enterRide(create){
  let step="starting authentication";
  const name=$("name").value.trim(),code=cleanCode($("group").value);
  if(!name||!code){alert("Enter your name and group code.");return;}
  const ageValue=$("age").value.trim(),age=ageValue?Number(ageValue):null;
  if(age!==null&&(!Number.isInteger(age)||age<16||age>99)){alert("Enter a valid age (16–99), or leave it blank.");return;}
  const profile={name,age,bloodGroup:$("bloodGroup").value||"",bike:$("bike").value.trim()};
  try{
    setStatus("Connecting…");
    step="signing in";
    const credential=auth.currentUser?{user:auth.currentUser}:await signInAnonymously(auth);
    state.user=credential.user;state.name=name;state.code=code;
    step="checking ride code";
    const leaderRef=ref(db,`rides/${code}/leaderUid`),leaderSnap=await get(leaderRef);
    if(create){
      if(leaderSnap.exists()){alert("This group code already exists. Choose another code.");setStatus("Not joined");return;}
      state.leaderUid=state.user.uid;state.isLeader=true;
      step="creating ride leader";
      await set(leaderRef,state.user.uid);
    }else{
      if(!leaderSnap.exists()){alert("Ride code not found. Ask your Leader to create it first.");setStatus("Not joined");return;}
      state.leaderUid=leaderSnap.val();state.isLeader=state.user.uid===state.leaderUid;
    }
    step="saving member profile";
    await set(ref(db,`rides/${code}/members/${state.user.uid}`),{...profile,joinedAt:Date.now()});
    if(create){
      const tripName=$("tripName").value.trim()||`${name}'s Trip`;
      const tripDescription=$("tripDescription").value.trim();
      step="saving trip details";
      await set(ref(db,`rides/${code}/trip`),{name:tripName,description:tripDescription,createdAt:Date.now(),createdBy:state.user.uid});
    }
    saveSession();activateRide();
    if(Notification.permission==="default")await Notification.requestPermission();
  }catch(err){console.error("Ride entry error:",err);setStatus("Connection error");alert("Could not join while "+step+": "+err.message);}
}

function renderRiderList(){
  const list=$("riderList");list.innerHTML="";
  const entries=Object.entries(state.latestRiders);
  $("riderCount").textContent=entries.length;$("riderCountChip").textContent=entries.length;
  $("riderSubtext").textContent=entries.length?"Tap a rider card to focus their location":"Waiting for rider GPS";
  entries.sort(([a],[b])=>a===state.leaderUid?-1:b===state.leaderUid?1:0);
  const peopleEl=$("expensePeople");if(peopleEl)peopleEl.textContent=String(Math.max(1,entries.length));
  entries.forEach(([uid,r])=>{
    const color=colorFor(uid),li=document.createElement("li");li.style.setProperty("--rider-color",color);li.classList.toggle("selected",state.selectedUid===uid);li.setAttribute("role","button");li.setAttribute("tabindex","0");
    const main=document.createElement("div");main.className="rider-main";
    const swatch=document.createElement("span");swatch.className="rider-swatch";
    const text=document.createElement("div");text.style.minWidth="0";
    const name=document.createElement("div");name.className="rider-name";name.textContent=(r.name||"Rider")+(uid===state.leaderUid?" · Leader":"");
    const meta=document.createElement("small");meta.className="rider-meta";meta.textContent=r.bike||"Bike not specified";
    text.append(name,meta);main.append(swatch,text);
    const right=document.createElement("div");right.className="rider-right";
    const age=document.createElement("strong");age.textContent=typeof r.lat==="number"?`±${Math.round(r.accuracy||0)} m`:"No GPS";
    const status=document.createElement("small");status.textContent=r.updatedAt?`Updated ${formatTime(r.updatedAt)}`:"Waiting for GPS";
    const tag=document.createElement("div");tag.className="locate-tag";tag.textContent="TAP TO LOCATE ↗";
    right.append(age,status,tag);li.append(main,right);
    li.addEventListener("click",()=>locateRider(uid));li.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();locateRider(uid);}});
    list.append(li);
  });
}

function routeStatus(message,isError=false){
  const el=$("routeMessage");if(el){el.textContent=message;el.classList.toggle("error",isError);}
}
function formatDistance(m){return m>=1000?(m/1000).toFixed(1)+" km":Math.round(m)+" m";}
function formatDuration(seconds){const mins=Math.max(1,Math.round(seconds/60));const h=Math.floor(mins/60),m=mins%60;return h?`${h} hr ${m} min`:`${m} min`;}
async function geocodePlace(queryText){
  const coordinates=queryText.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  if(coordinates){const lat=Number(coordinates[1]),lng=Number(coordinates[2]);if(Math.abs(lat)<=90&&Math.abs(lng)<=180)return {lat,lng,label:`${lat.toFixed(5)}, ${lng.toFixed(5)}`};}
  const url=`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(queryText)}`;
  const response=await fetch(url,{headers:{"Accept":"application/json"}});
  if(!response.ok)throw new Error("Place search is temporarily unavailable. Try again.");
  const results=await response.json();if(!results.length)throw new Error(`Could not find “${queryText}”. Try a nearby landmark or full place name.`);
  return {lat:Number(results[0].lat),lng:Number(results[0].lon),label:results[0].display_name};
}

function updateRoutePickButtons(){
  const start=$("pickStartBtn"),destination=$("pickDestinationBtn");
  if(start){start.classList.toggle("pick-active",state.routePickMode==="start");start.textContent=state.routePickMode==="start"?"Tap map to set Start…":"＋ Pick Start on Map";}
  if(destination){destination.classList.toggle("pick-active",state.routePickMode==="destination");destination.textContent=state.routePickMode==="destination"?"Tap map to set Destination…":"⚑ Pick Destination";}
  if(state.map){const el=state.map.getContainer();el.classList.toggle("map-picking",!!state.routePickMode);}
}
async function reverseLabel(lat,lng){
  try{const response=await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`);if(!response.ok)throw new Error("reverse lookup failed");const place=await response.json();return (place.name?place.name+", ":"")+(place.address?.suburb||place.address?.town||place.address?.city||place.address?.village||place.display_name?.split(",").slice(0,3).join(", ")||`${lat.toFixed(5)}, ${lng.toFixed(5)}`);}catch{return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;}
}
async function setRoutePoint(which,point,zoomTo=true){
  const input=$(which==="start"?"routeStart":"routeDestination");
  input.value=`${point.lat.toFixed(6)}, ${point.lng.toFixed(6)}`;
  const label=await reverseLabel(point.lat,point.lng);input.value=label;
  const icon=L.divIcon({className:"route-point-icon",html:`<span class="route-point-pin ${which}">${which==="start"?"S":"D"}</span>`,iconSize:[30,38],iconAnchor:[15,34]});
  let marker=which==="start"?state.routeStartMarker:state.routeDestinationMarker;
  if(marker){marker.setLatLng([point.lat,point.lng]);marker.setIcon(icon);}
  else{marker=L.marker([point.lat,point.lng],{icon,draggable:state.isLeader,title:which==="start"?"Start point":"Destination"}).addTo(state.map);marker.on("dragend",async()=>{const ll=marker.getLatLng();await setRoutePoint(which,{lat:ll.lat,lng:ll.lng},false);});if(which==="start")state.routeStartMarker=marker;else state.routeDestinationMarker=marker;}
  if(zoomTo)state.map.flyTo([point.lat,point.lng],Math.max(13,state.map.getZoom()),{duration:.45});
  routeStatus(`${which==="start"?"Start":"Destination"} selected on map. You can drag its pin to adjust it.`);
}
function restoreRoutePointMarkers(data){
  if(!data?.start||!data?.destination)return;
  setRoutePoint("start",data.start,false);setRoutePoint("destination",data.destination,false);
}

function drawSharedRoute(routeData){
  if(!state.map)return;
  if(state.routeLayer){state.map.removeLayer(state.routeLayer);state.routeLayer=null;}
  state.routeAlternativeLayers.forEach(layer=>state.map.removeLayer(layer));state.routeAlternativeLayers=[];
  if(!routeData||!Array.isArray(routeData.routes)||!routeData.routes.length){$("routeSummary").classList.add("hidden");$("routeOptions").innerHTML="";return;}
  const active=Math.min(routeData.selectedIndex||0,routeData.routes.length-1);
  routeData.routes.forEach((route,index)=>{
    if(!Array.isArray(route.coordinates)||route.coordinates.length<2)return;
    const latlngs=route.coordinates.map(c=>[c[1],c[0]]);
    if(index===active){state.routeLayer=L.polyline(latlngs,{color:"#ff8a45",weight:6,opacity:.95,lineJoin:"round"}).addTo(state.map);}
    else{const layer=L.polyline(latlngs,{color:"#91a5b8",weight:4,opacity:.62,dashArray:"8 9"}).addTo(state.map);state.routeAlternativeLayers.push(layer);}
  });
  if(routeData.start&&routeData.destination)restoreRoutePointMarkers(routeData);
  const route=routeData.routes[active];
  $("routeSummary").classList.remove("hidden");
  $("routeSummary").innerHTML=`<div class="route-endpoints"><span>START</span><strong>${safeText(routeData.startLabel||"Start")}</strong><span>DESTINATION</span><strong>${safeText(routeData.destinationLabel||"Destination")}</strong></div><div class="route-metrics"><div><strong>${formatDistance(route.distance)}</strong><small>Distance</small></div><div><strong>${formatDuration(route.duration)}</strong><small>Estimated time</small></div></div><p>ETA is an estimate and does not include live traffic.</p>`;
  const options=$("routeOptions");options.innerHTML="";
  routeData.routes.forEach((r,index)=>{
    const button=document.createElement("button");button.type="button";button.className="route-option"+(index===active?" active":"");
    button.innerHTML=`<span><strong>${index===0?"Recommended":"Alternative "+(index+1)}</strong><small>${formatDistance(r.distance)} · ${formatDuration(r.duration)}</small></span><span>${index===active?"SELECTED":"VIEW ROUTE ↗"}</span>`;
    button.addEventListener("click",async()=>{
      if(state.isLeader){try{await update(ref(db,`rides/${state.code}/route`),{selectedIndex:index,updatedAt:Date.now()});}catch(e){routeStatus("Could not update selected route: "+e.message,true);}}
      else{routeStatus("Only the Leader can change the shared route.",true);}
    });options.append(button);
  });
  const all=[];routeData.routes.forEach(r=>(r.coordinates||[]).forEach(c=>all.push([c[1],c[0]])));
  if(all.length)state.map.fitBounds(L.latLngBounds(all),{padding:[24,24],maxZoom:13});
  if($("routeLeaderTools"))$("routeLeaderTools").classList.toggle("hidden",!state.isLeader);
  $("routeSync").textContent=state.isLeader?"LEADER CONTROL":"SHARED ROUTE";
}
function listenToRoute(){
  if(state.routeUnsubscribe)state.routeUnsubscribe();
  state.routeUnsubscribe=onValue(ref(db,`rides/${state.code}/route`),snap=>{
    const data=snap.val();
    if(!data||!Array.isArray(data.routes)||!data.routes.length){$("routeSync").textContent="NO ROUTE YET";$("routeSummary").classList.add("hidden");$("routeOptions").innerHTML="";if(state.routeLayer){state.map.removeLayer(state.routeLayer);state.routeLayer=null;}state.routeAlternativeLayers.forEach(layer=>state.map.removeLayer(layer));state.routeAlternativeLayers=[];return;}
    if(state.isLeader){$("routeStart").value=data.startInput||data.startLabel||"";$("routeDestination").value=data.destinationInput||data.destinationLabel||"";}
    drawSharedRoute(data);
  },err=>routeStatus("Route sync error: "+err.message,true));
}
async function planSharedRoutes(){
  if(!state.isLeader){routeStatus("Only the Leader can plan the group route.",true);return;}
  const startText=$("routeStart").value.trim(),destinationText=$("routeDestination").value.trim();
  if(!startText||!destinationText){routeStatus("Enter both a start point and destination.",true);return;}
  const button=$("findRoutesBtn");button.disabled=true;button.textContent="Finding routes…";routeStatus("Searching places and comparing road routes…");
  try{
    const start=await geocodePlace(startText);
    await new Promise(resolve=>setTimeout(resolve,1100));
    const destination=await geocodePlace(destinationText);
    const url=`https://router.project-osrm.org/route/v1/driving/${start.lng},${start.lat};${destination.lng},${destination.lat}?alternatives=true&overview=full&geometries=geojson&steps=false`;
    const response=await fetch(url);if(!response.ok)throw new Error("Route service is unavailable. Please try again shortly.");
    const result=await response.json();if(result.code!=="Ok"||!result.routes?.length)throw new Error("No road route found for these places. Try more specific locations.");
    const routes=result.routes.slice(0,3).map(r=>({distance:r.distance,duration:r.duration,coordinates:r.geometry.coordinates}));
    const payload={startInput:startText,destinationInput:destinationText,startLabel:start.label.split(",").slice(0,3).join(","),destinationLabel:destination.label.split(",").slice(0,3).join(","),start:{lat:start.lat,lng:start.lng},destination:{lat:destination.lat,lng:destination.lng},routes,selectedIndex:0,updatedAt:Date.now(),provider:"OpenStreetMap + OSRM"};
    await set(ref(db,`rides/${state.code}/route`),payload);
    routeStatus(`${routes.length} route option${routes.length===1?"":"s"} shared with your group.`);
  }catch(error){console.error("Route planning:",error);routeStatus(error.message||"Could not calculate route.",true);}
  finally{button.disabled=false;button.innerHTML='Find routes <span>↗</span>';}
}
function useCurrentLocationForStart(){
  if(!navigator.geolocation){routeStatus("GPS is not available in this browser.",true);return;}
  routeStatus("Getting your current location…");
  navigator.geolocation.getCurrentPosition(async pos=>{
    const {latitude,longitude}=pos.coords;
    await setRoutePoint("start",{lat:latitude,lng:longitude},true);routeStatus("Current location added as Start. Drag the pin if you want to adjust it.");
  },err=>routeStatus("Could not get location: "+err.message,true),{enableHighAccuracy:true,timeout:15000});
}

function listenToRiders(){
  if(state.unsubscribe)state.unsubscribe();
  const ridersRef=ref(db,`rides/${state.code}/locations`);
  state.unsubscribe=onValue(ridersRef,snap=>{
    state.latestRiders=snap.val()||{};
    Object.entries(state.latestRiders).forEach(([uid,r])=>markerFor(uid,r));
    for(const [uid,marker] of state.markers){if(!state.latestRiders[uid]){state.map.removeLayer(marker);state.markers.delete(uid);}}
    renderRiderList();
    const leader=state.latestRiders[state.leaderUid];if(!leader||!state.user)return;
    if(state.isLeader){
      let far=null,farDist=0;
      Object.entries(state.latestRiders).forEach(([uid,r])=>{if(uid===state.leaderUid||typeof r.lat!=="number")return;const d=distanceMeters(leader,r);if(d>2000&&d>farDist){far={r};farDist=d;}});
      if(far){$("leaderDistance").textContent=(farDist/1000).toFixed(2)+" km";if(!state.lastAlert)showAlert(`${far.r.name||"A rider"} is ${(farDist/1000).toFixed(2)} km away from you.`);state.lastAlert=true;}
      else{state.lastAlert=false;clearAlert();$("leaderDistance").textContent="Within 2 km";}
    }else{
      const me=state.latestRiders[state.user.uid];if(me&&typeof me.lat==="number"&&typeof leader.lat==="number"){
        const d=distanceMeters(me,leader);$("leaderDistance").textContent=(d/1000).toFixed(2)+" km";
        if(d>2000){if(!state.lastAlert)showAlert(`You are ${(d/1000).toFixed(2)} km away from the Leader.`);state.lastAlert=true;}else{state.lastAlert=false;clearAlert();}
      }
    }
  },err=>{setStatus("Database error");console.error("Location listener:",err);});
}

function startGps(){
  if(!navigator.geolocation){alert("This browser does not support GPS location.");return;}
  if(state.watchId!==null)navigator.geolocation.clearWatch(state.watchId);
  $("gpsState").textContent="Requesting";
  state.watchId=navigator.geolocation.watchPosition(async pos=>{
    const {latitude:lat,longitude:lng,accuracy}=pos.coords;
    $("gpsState").textContent=`±${Math.round(accuracy)}m`;
    const now=Date.now();if(now-state.lastGpsWrite<2500)return;state.lastGpsWrite=now;
    try{await set(ref(db,`rides/${state.code}/locations/${state.user.uid}`),{name:state.name,lat,lng,accuracy,updatedAt:Date.now(),bike:$("bike").value.trim()});}
    catch(e){setStatus("Upload error");console.error("GPS upload:",e);}
  },err=>{$("gpsState").textContent="Unavailable";alert("GPS error: "+err.message+" Allow Location permission and use HTTPS.");},{enableHighAccuracy:true,maximumAge:1000,timeout:20000});
}

function listenToChat(){
  if(state.chatUnsubscribe)state.chatUnsubscribe();
  const messagesRef=query(ref(db,`rides/${state.code}/chat`),limitToLast(100));
  state.chatUnsubscribe=onValue(messagesRef,snap=>{
    const messages=snap.val()||{},container=$("chatMessages"),wasNearBottom=container.scrollHeight-container.scrollTop-container.clientHeight<70;
    container.innerHTML="";
    const ordered=Object.entries(messages).sort((a,b)=>(a[1].createdAt||0)-(b[1].createdAt||0));
    if(!ordered.length){const empty=document.createElement("div");empty.className="chat-empty";empty.textContent="No messages yet. Say hello to your group!";container.append(empty);return;}
    ordered.forEach(([id,msg])=>{
      if(!state.seenChatIds.has(id)){if(msg.senderUid!==state.user.uid&&!state.chatOpen)state.unread++;state.seenChatIds.add(id);}
      const bubble=document.createElement("div");bubble.className="chat-message"+(msg.senderUid===state.user.uid?" mine":"");
      const sender=document.createElement("div");sender.className="sender";sender.textContent=msg.senderUid===state.user.uid?"You":(msg.senderName||"Rider");
      const body=document.createElement("div");body.className="body";body.textContent=msg.text||"";
      const time=document.createElement("time");time.textContent=formatTime(msg.createdAt);
      bubble.append(sender,body,time);container.append(bubble);
    });
    if(wasNearBottom||state.chatOpen)container.scrollTop=container.scrollHeight;
    updateUnread();
  },err=>{console.error("Chat listener:",err);});
}
function listenToSos(){
  if(state.sosUnsubscribe)state.sosUnsubscribe();if(state.routeUnsubscribe)state.routeUnsubscribe();if(state.expensesUnsubscribe)state.expensesUnsubscribe();if(state.tripUnsubscribe)state.tripUnsubscribe();
  state.sosUnsubscribe=onValue(ref(db,`rides/${state.code}/sos`),snap=>{
    const signals=snap.val()||{},box=$("sosStatus");box.innerHTML="";
    const active=Object.entries(signals).filter(([,s])=>s&&s.active!==false);
    if(!active.length){box.classList.add("hidden");return;}
    box.classList.remove("hidden");
    active.sort((a,b)=>(b[1].createdAt||0)-(a[1].createdAt||0));
    active.forEach(([uid,s])=>{
      const item=document.createElement("div");item.className="alert sos-alert";
      const msg=document.createElement("strong");msg.textContent="SOS: "+(s.name||"A rider")+" needs help · "+formatTime(s.createdAt);item.append(msg);
      if(uid===state.user.uid){const clear=document.createElement("button");clear.type="button";clear.className="secondary small";clear.textContent="I'm safe";clear.addEventListener("click",async()=>{try{await remove(ref(db,`rides/${state.code}/sos/${uid}`));}catch(e){alert("Could not clear SOS: "+e.message);}});item.append(clear);}
      box.append(item);
      const key="sos:"+uid+":"+s.createdAt;
      if(uid!==state.user.uid&&!state.seenChatIds.has(key)){state.seenChatIds.add(key);if("Notification" in window&&Notification.permission==="granted")new Notification("Tripora SOS",{body:(s.name||"A rider")+" needs help."});if("vibrate" in navigator)navigator.vibrate([350,120,350]);}
    });
  },err=>console.error("SOS listener:",err));
}

function money(value){return "₹"+Number(value||0).toLocaleString("en-IN",{maximumFractionDigits:2});}
function selectTab(tab){
  const ride=tab==="ride";
  $("rideTab").classList.toggle("hidden",!ride);$("budgetTab").classList.toggle("hidden",ride);
  
function adminMessage(message,isError=false){const el=$("adminMessage");if(el){el.textContent=message;el.classList.toggle("error",isError);}}
async function callAdmin(name,args={}){const fn=httpsCallable(functions,name);const result=await fn(args);return result.data;}
async function openAdmin(){$("adminPanel").classList.remove("hidden");const user=auth.currentUser;if(user&&!user.isAnonymous){$("adminIdentity").textContent=user.email||"Google account";$("adminSignedOut").classList.add("hidden");try{const result=await callAdmin("bootstrapAdmin");if(result.isAdmin){await auth.currentUser.getIdToken(true);$("adminContent").classList.remove("hidden");await loadAdminOverview();}else adminMessage("This Google account is not authorized as the Tripora owner.",true);}catch(e){adminMessage("Admin setup required: "+e.message,true);}}else{$("adminSignedOut").classList.remove("hidden");$("adminContent").classList.add("hidden");}}
async function adminGoogleLogin(){try{adminMessage("Connecting your Google account…");const provider=new GoogleAuthProvider();provider.setCustomParameters({prompt:"select_account"});const current=auth.currentUser;let credential;if(current?.isAnonymous){credential=await linkWithPopup(current,provider);}else{credential=await signInWithPopup(auth,provider);}$("adminIdentity").textContent=credential.user.email||"Google account";$("adminSignedOut").classList.add("hidden");const result=await callAdmin("bootstrapAdmin");if(!result.isAdmin)throw new Error("This Google account is not the configured owner account.");await credential.user.getIdToken(true);$("adminContent").classList.remove("hidden");adminMessage("Admin access verified.");await loadAdminOverview();}catch(e){console.error(e);adminMessage("Google sign-in failed: "+e.message,true);}}
async function loadAdminOverview(){try{adminMessage("Loading secure admin overview…");const data=await callAdmin("adminOverview");$("adminTripCount").textContent=data.tripCount;$("adminMemberCount").textContent=data.memberCount;$("adminExpenseCount").textContent=data.expenseCount;const list=$("adminTrips");list.innerHTML="";if(!data.trips.length){list.textContent="No trips found.";}for(const trip of data.trips){const row=document.createElement("div");row.className="admin-trip-row";const info=document.createElement("div");const title=document.createElement("strong");title.textContent=trip.name||trip.code;const sub=document.createElement("small");sub.textContent=`${trip.code} · ${trip.members} members · ${trip.expenses} expenses`;info.append(title,sub);const del=document.createElement("button");del.type="button";del.className="secondary small danger-button";del.textContent="Delete";del.addEventListener("click",async()=>{if(!confirm(`Permanently delete trip ${trip.code} and all its data?`))return;try{await callAdmin("adminDeleteTrip",{code:trip.code});await loadAdminOverview();}catch(e){adminMessage(e.message,true);}});row.append(info,del);list.append(row);}const users=$("adminUsers");users.innerHTML="";for(const user of (data.users||[])){const row=document.createElement("div");row.className="admin-trip-row";const info=document.createElement("div");const title=document.createElement("strong");title.textContent=user.email||user.uid;const sub=document.createElement("small");sub.textContent=(user.disabled?"Disabled":"Active")+" · "+user.uid;info.append(title,sub);const toggle=document.createElement("button");toggle.type="button";toggle.className="secondary small";toggle.textContent=user.disabled?"Enable":"Disable";toggle.addEventListener("click",async()=>{if(!confirm(`${user.disabled?"Enable":"Disable"} ${user.email||user.uid}?`))return;try{await callAdmin("adminSetUserDisabled",{uid:user.uid,disabled:!user.disabled});await loadAdminOverview();}catch(err){adminMessage(err.message,true);}});row.append(info,toggle);users.append(row);}adminMessage("Overview updated.");}catch(e){adminMessage("Could not load admin overview: "+e.message,true);}}
async function exportAdminBackup(){try{adminMessage("Preparing backup…");const data=await callAdmin("adminExportBackup");const blob=new Blob([JSON.stringify(data,null,2)],{type:"application/json"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=`tripora-backup-${new Date().toISOString().slice(0,10)}.json`;a.click();URL.revokeObjectURL(url);adminMessage("Backup downloaded. Store it securely.");}catch(e){adminMessage("Backup failed: "+e.message,true);}}
async function adminGoogleLogout(){try{await signOut(auth);$("adminContent").classList.add("hidden");$("adminSignedOut").classList.remove("hidden");adminMessage("Signed out.");}catch(e){adminMessage(e.message,true);}}

document.querySelectorAll(".app-tab").forEach(b=>b.classList.toggle("active",b.dataset.tab===tab));
  if(ride&&state.map)setTimeout(()=>state.map.invalidateSize(),100);
}
function listenToTrip(){
  if(state.tripUnsubscribe)state.tripUnsubscribe();
  state.tripUnsubscribe=onValue(ref(db,`rides/${state.code}/trip`),snap=>{
    const trip=snap.val()||{};state.tripName=trip.name||"Group trip";state.tripDescription=trip.description||"Plan the route, stay connected and track shared spending.";
    $("sharedTripName").textContent=state.tripName;$("sharedTripDescription").textContent=state.tripDescription||"Plan the route, stay connected and track shared spending.";
    $("rideTitle").textContent=state.tripName;
    if(state.isLeader&&!trip.name){$("sharedTripName").textContent="Name your trip on the next trip setup";}
  },err=>console.error("Trip details listener:",err));
}
function renderExpenses(items){
  const rows=Object.entries(items||{}).sort((a,b)=>(b[1].createdAt||0)-(a[1].createdAt||0));
  const total=rows.reduce((sum,[,e])=>sum+Number(e.amount||0),0);
  const people=Math.max(1,Object.keys(state.latestRiders||{}).length||1);
  $("expenseTotal").textContent=money(total);$("expensePerPerson").textContent=money(total/people);$("expensePeople").textContent=String(people);$("expenseCount").textContent=`${rows.length} item${rows.length===1?"":"s"}`;
  const list=$("expenseList");list.innerHTML="";
  if(!rows.length){const empty=document.createElement("p");empty.className="expense-empty";empty.textContent="No expenses yet. Add your first shared trip cost.";list.append(empty);return;}
  rows.forEach(([id,e])=>{
    const item=document.createElement("article");item.className="expense-item";
    const icon=document.createElement("span");icon.className="expense-icon";icon.textContent=({Fuel:"⛽",Food:"🍽️",Stay:"🛏️","Toll & Parking":"🛣️",Activities:"🎟️",Other:"🧾"})[e.category]||"🧾";
    const detail=document.createElement("div");detail.className="expense-detail";
    const title=document.createElement("strong");title.textContent=e.title||"Trip expense";
    const meta=document.createElement("small");meta.textContent=`${e.category||"Other"} · Paid by ${e.paidByName||"Trip member"} · Split among ${e.peopleAtAdd||people}`;
    detail.append(title,meta);const amount=document.createElement("strong");amount.className="expense-amount";amount.textContent=money(e.amount);
    item.append(icon,detail,amount);
    if(e.paidByUid===state.user.uid){const del=document.createElement("button");del.type="button";del.className="expense-delete";del.title="Delete your expense";del.textContent="×";del.addEventListener("click",async()=>{if(confirm("Delete this expense?")){try{await remove(ref(db,`rides/${state.code}/expenses/${id}`));}catch(err){alert("Could not delete expense: "+err.message);}}});item.append(del);}
    list.append(item);
  });
}
function listenToExpenses(){
  if(state.expensesUnsubscribe)state.expensesUnsubscribe();
  state.expensesUnsubscribe=onValue(ref(db,`rides/${state.code}/expenses`),snap=>renderExpenses(snap.val()||{}),err=>alert("Expense sync error: "+err.message));
}
async function addExpense(event){
  event.preventDefault();if(!state.user)return;
  const title=$("expenseTitle").value.trim(),amount=Number($("expenseAmount").value),category=$("expenseCategory").value;
  if(!title||!Number.isFinite(amount)||amount<=0){alert("Enter an expense name and a valid amount.");return;}
  const button=$("addExpenseBtn");button.disabled=true;
  try{const item=push(ref(db,`rides/${state.code}/expenses`));await set(item,{title,amount,category,paidByUid:state.user.uid,paidByName:state.name,createdAt:Date.now(),peopleAtAdd:Math.max(1,Object.keys(state.latestRiders||{}).length)});$("expenseForm").reset();}
  catch(err){alert("Expense not saved: "+err.message);}
  finally{button.disabled=false;}
}

function updateUnread(){const badge=$("unreadCount");badge.textContent=state.unread>99?"99+":String(state.unread);badge.classList.toggle("hidden",state.unread===0);}
function toggleChat(open){state.chatOpen=open;$("chatPanel").classList.toggle("hidden",!open);if(open){state.unread=0;updateUnread();setTimeout(()=>{$("chatMessages").scrollTop=$("chatMessages").scrollHeight;$("chatInput").focus();},50);}}
async function sendChat(event){
  event.preventDefault();const text=$("chatInput").value.trim();if(!text||!state.user)return;
  if(Date.now()-state.lastChatAt<700){return;}state.lastChatAt=Date.now();
  const sendBtn=$("chatSend");sendBtn.disabled=true;
  try{const chatRef=push(ref(db,`rides/${state.code}/chat`));await set(chatRef,{senderUid:state.user.uid,senderName:state.name,text,createdAt:Date.now()});$("chatInput").value="";}
  catch(err){console.error("Chat send:",err);alert("Message not sent: "+err.message);}
  finally{sendBtn.disabled=false;}
}

async function restorePreviousRide(user){
  const saved=localStorage.getItem(SESSION_KEY);if(!saved||!user)return;
  $("restoreHint").classList.remove("hidden");
  try{
    const session=JSON.parse(saved),code=cleanCode(session.code);if(!code)throw new Error("Invalid saved session");
    const [leaderSnap,memberSnap]=await Promise.all([get(ref(db,`rides/${code}/leaderUid`)),get(ref(db,`rides/${code}/members/${user.uid}`))]);
    if(!leaderSnap.exists()||!memberSnap.exists())throw new Error("Your membership is no longer active");
    const member=memberSnap.val();state.user=user;state.code=code;state.name=member.name||session.name||"Rider";state.leaderUid=leaderSnap.val();state.isLeader=user.uid===state.leaderUid;
    $("name").value=state.name;$("group").value=code;$("age").value=member.age??"";$("bloodGroup").value=member.bloodGroup||"";$("bike").value=member.bike||"";
    saveSession();activateRide();
  }catch(err){console.info("Saved ride could not be restored:",err.message);clearSession();setStatus("Not joined");}
  finally{$("restoreHint").classList.add("hidden");}
}

async function leaveRide(){
  if(!confirm("Leave this ride on this device?"))return;
  if(state.watchId!==null)navigator.geolocation.clearWatch(state.watchId);
  if(state.unsubscribe)state.unsubscribe();if(state.chatUnsubscribe)state.chatUnsubscribe();if(state.sosUnsubscribe)state.sosUnsubscribe();if(state.routeUnsubscribe)state.routeUnsubscribe();if(state.expensesUnsubscribe)state.expensesUnsubscribe();if(state.tripUnsubscribe)state.tripUnsubscribe();
  if(state.user&&state.code){try{await remove(ref(db,`rides/${state.code}/locations/${state.user.uid}`));await remove(ref(db,`rides/${state.code}/members/${state.user.uid}`));}catch(e){console.warn("Leave cleanup:",e);}}
  clearSession();location.reload();
}


function adminMessage(message,isError=false){const el=$("adminMessage");if(el){el.textContent=message;el.classList.toggle("error",isError);}}
async function callAdmin(name,args={}){const fn=httpsCallable(functions,name);const result=await fn(args);return result.data;}
async function openAdmin(){$("adminPanel").classList.remove("hidden");const user=auth.currentUser;if(user&&!user.isAnonymous){$("adminIdentity").textContent=user.email||"Google account";$("adminSignedOut").classList.add("hidden");try{const result=await callAdmin("bootstrapAdmin");if(result.isAdmin){await auth.currentUser.getIdToken(true);$("adminContent").classList.remove("hidden");await loadAdminOverview();}else adminMessage("This Google account is not authorized as the Tripora owner.",true);}catch(e){adminMessage("Admin setup required: "+e.message,true);}}else{$("adminSignedOut").classList.remove("hidden");$("adminContent").classList.add("hidden");}}
async function adminGoogleLogin(){try{adminMessage("Connecting your Google account…");const provider=new GoogleAuthProvider();provider.setCustomParameters({prompt:"select_account"});const current=auth.currentUser;let credential;if(current?.isAnonymous){credential=await linkWithPopup(current,provider);}else{credential=await signInWithPopup(auth,provider);}$("adminIdentity").textContent=credential.user.email||"Google account";$("adminSignedOut").classList.add("hidden");const result=await callAdmin("bootstrapAdmin");if(!result.isAdmin)throw new Error("This Google account is not the configured owner account.");await credential.user.getIdToken(true);$("adminContent").classList.remove("hidden");adminMessage("Admin access verified.");await loadAdminOverview();}catch(e){console.error(e);adminMessage("Google sign-in failed: "+e.message,true);}}
async function loadAdminOverview(){try{adminMessage("Loading secure admin overview…");const data=await callAdmin("adminOverview");$("adminTripCount").textContent=data.tripCount;$("adminMemberCount").textContent=data.memberCount;$("adminExpenseCount").textContent=data.expenseCount;const list=$("adminTrips");list.innerHTML="";if(!data.trips.length){list.textContent="No trips found.";}for(const trip of data.trips){const row=document.createElement("div");row.className="admin-trip-row";const info=document.createElement("div");const title=document.createElement("strong");title.textContent=trip.name||trip.code;const sub=document.createElement("small");sub.textContent=`${trip.code} · ${trip.members} members · ${trip.expenses} expenses`;info.append(title,sub);const del=document.createElement("button");del.type="button";del.className="secondary small danger-button";del.textContent="Delete";del.addEventListener("click",async()=>{if(!confirm(`Permanently delete trip ${trip.code} and all its data?`))return;try{await callAdmin("adminDeleteTrip",{code:trip.code});await loadAdminOverview();}catch(e){adminMessage(e.message,true);}});row.append(info,del);list.append(row);}const users=$("adminUsers");users.innerHTML="";for(const user of (data.users||[])){const row=document.createElement("div");row.className="admin-trip-row";const info=document.createElement("div");const title=document.createElement("strong");title.textContent=user.email||user.uid;const sub=document.createElement("small");sub.textContent=(user.disabled?"Disabled":"Active")+" · "+user.uid;info.append(title,sub);const toggle=document.createElement("button");toggle.type="button";toggle.className="secondary small";toggle.textContent=user.disabled?"Enable":"Disable";toggle.addEventListener("click",async()=>{if(!confirm(`${user.disabled?"Enable":"Disable"} ${user.email||user.uid}?`))return;try{await callAdmin("adminSetUserDisabled",{uid:user.uid,disabled:!user.disabled});await loadAdminOverview();}catch(err){adminMessage(err.message,true);}});row.append(info,toggle);users.append(row);}adminMessage("Overview updated.");}catch(e){adminMessage("Could not load admin overview: "+e.message,true);}}
async function exportAdminBackup(){try{adminMessage("Preparing backup…");const data=await callAdmin("adminExportBackup");const blob=new Blob([JSON.stringify(data,null,2)],{type:"application/json"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=`tripora-backup-${new Date().toISOString().slice(0,10)}.json`;a.click();URL.revokeObjectURL(url);adminMessage("Backup downloaded. Store it securely.");}catch(e){adminMessage("Backup failed: "+e.message,true);}}
async function adminGoogleLogout(){try{await signOut(auth);$("adminContent").classList.add("hidden");$("adminSignedOut").classList.remove("hidden");adminMessage("Signed out.");}catch(e){adminMessage(e.message,true);}}

document.querySelectorAll(".app-tab").forEach(b=>b.addEventListener("click",()=>selectTab(b.dataset.tab)));
$("expenseForm").addEventListener("submit",addExpense);
$("mapStyle").addEventListener("change",e=>applyMapStyle(e.target.value));
$("adminOpenBtn").addEventListener("click",openAdmin);$("adminCloseBtn").addEventListener("click",()=>$("adminPanel").classList.add("hidden"));$("adminLoginBtn").addEventListener("click",adminGoogleLogin);$("adminRefreshBtn").addEventListener("click",loadAdminOverview);$("adminBackupBtn").addEventListener("click",exportAdminBackup);$("adminLogoutBtn").addEventListener("click",adminGoogleLogout);
$("findRoutesBtn").addEventListener("click",planSharedRoutes);$("useMyLocation").addEventListener("click",useCurrentLocationForStart);
$("pickStartBtn").addEventListener("click",()=>{if(!state.isLeader)return;state.routePickMode=state.routePickMode==="start"?null:"start";updateRoutePickButtons();routeStatus(state.routePickMode?"Tap anywhere on the map to choose the Start point.":"Map selection cancelled.");});
$("pickDestinationBtn").addEventListener("click",()=>{if(!state.isLeader)return;state.routePickMode=state.routePickMode==="destination"?null:"destination";updateRoutePickButtons();routeStatus(state.routePickMode?"Tap anywhere on the map to choose the Destination.":"Map selection cancelled.");});
$("swapRouteBtn").addEventListener("click",()=>{if(!state.isLeader)return;const a=$("routeStart").value,b=$("routeDestination").value;if(!a||!b){routeStatus("Choose both Start and Destination before swapping.",true);return;}const sm=state.routeStartMarker,dm=state.routeDestinationMarker;const sp=sm?.getLatLng(),dp=dm?.getLatLng();$("routeStart").value=b;$("routeDestination").value=a;[sm,dm].forEach(m=>{if(m)state.map.removeLayer(m);});state.routeStartMarker=null;state.routeDestinationMarker=null;if(dp)setRoutePoint("start",{lat:dp.lat,lng:dp.lng},false);if(sp)setRoutePoint("destination",{lat:sp.lat,lng:sp.lng},false);routeStatus("Start and destination swapped. Select Find routes to update the group.");});
$("createBtn").addEventListener("click",()=>enterRide(true));$("joinBtn").addEventListener("click",()=>enterRide(false));$("leaveBtn").addEventListener("click",leaveRide);
$("sosBtn").addEventListener("click",async()=>{if(!state.user)return;if(!confirm("Send an SOS to everyone in this ride? Use this only if you need help."))return;try{await set(ref(db,`rides/${state.code}/sos/${state.user.uid}`),{name:state.name,createdAt:Date.now(),active:true});alert("SOS sent. Online group members will see the alert.");}catch(e){alert("SOS could not be sent: "+e.message);}});
$("chatToggle").addEventListener("click",()=>toggleChat(true));$("chatClose").addEventListener("click",()=>toggleChat(false));$("chatForm").addEventListener("submit",sendChat);
if("serviceWorker" in navigator)window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(console.warn));

const savedTheme=localStorage.getItem("ride-theme")||"dark";if(savedTheme==="light")document.body.classList.add("light");
$("themeBtn").textContent=savedTheme==="light"?"🌙":"☀️";
$("themeBtn").addEventListener("click",()=>{const light=document.body.classList.toggle("light");localStorage.setItem("ride-theme",light?"light":"dark");$("themeBtn").textContent=light?"🌙":"☀️";$("themeBtn").setAttribute("aria-label",light?"Switch to dark theme":"Switch to light theme");if(state.map)setTimeout(()=>state.map.invalidateSize(),100);});
$("shareBtn").addEventListener("click",async()=>{const shareText=`Join my Tripora trip. Group code: ${state.code}`;try{if(navigator.share)await navigator.share({title:"Tripora",text:shareText});else if(navigator.clipboard){await navigator.clipboard.writeText(shareText);alert("Ride code copied. Share it with your friends.");}else alert(shareText);}catch(e){if(e.name!=="AbortError")alert(shareText);}});

onAuthStateChanged(auth,user=>{if(user)restorePreviousRide(user);});
