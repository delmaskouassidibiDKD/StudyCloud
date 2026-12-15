import{r as o,j as e}from"./vendor-react-ku8NPoP3.js";import{F as oe,l as se,i as le,a as de,b as ie}from"./vendor-calendar-BCK4a8S2.js";import{as as ce,a7 as B,S as h}from"./index-C_cKnTLV.js";import{N as ue,P as xe,c7 as P,X as Y,s as me,b9 as pe,T as be,bY as fe}from"./vendor-icons-CcPsGeT8.js";import"./vendor-agents-B2c33b8v.js";import"./vendor-pdf-DyF6_B0i.js";import"./vendor-math-fJ6PKPLJ.js";const he=[{name:"Bleu",value:"#2563EB",bg:"bg-blue-600"},{name:"Vert",value:"#16A34A",bg:"bg-green-600"},{name:"Rouge",value:"#DC2626",bg:"bg-red-600"},{name:"Orange",value:"#EA580C",bg:"bg-orange-600"},{name:"Violet",value:"#9333EA",bg:"bg-purple-600"},{name:"Rose",value:"#DB2777",bg:"bg-pink-600"}],Ee=({onBack:V})=>{const D=o.useRef(null),G=[],[g,i]=o.useState(()=>{const t=localStorage.getItem("unifolder_calendar_data");if(t)try{return JSON.parse(t)}catch(a){console.error(a)}return G});o.useEffect(()=>{localStorage.setItem("unifolder_calendar_data",JSON.stringify(g)),ce()},[g]),o.useEffect(()=>{const t=()=>{try{const n=localStorage.getItem("unifolder_calendar_data");i(n?JSON.parse(n):[])}catch{i([])}};window.addEventListener("unifolder_data_restored",t);const a=B()||(typeof localStorage<"u"?localStorage.getItem("unifolder_user_id"):"")||"";if(!a||a==="default-user"){i([]);return}return h.getCalendarEvents(a).then(n=>{if(n&&n.success&&Array.isArray(n.data)){const l=n.data.map(r=>({id:r.id,title:r.title,start:r.start_date,end:r.end_date||void 0,allDay:!!r.all_day,color:r.color||"#2563EB",description:r.description||void 0,location:r.location||void 0}));i(l),localStorage.setItem("unifolder_calendar_data",JSON.stringify(l))}}).catch(n=>{console.warn("[Calendar] Erreur chargement événements D1:",n)}),()=>window.removeEventListener("unifolder_data_restored",t)},[]);const[q,p]=o.useState(!1),[b,C]=o.useState(null),[v,w]=o.useState(""),[x,S]=o.useState(""),[z,j]=o.useState("09:00"),[O,f]=o.useState("10:00"),[u,y]=o.useState(!1),[_,A]=o.useState("#2563EB"),[T,N]=o.useState(""),[M,k]=o.useState(""),[s,m]=o.useState(null),H=new Date().getFullYear(),[R,U]=o.useState(H),[J,W]=o.useState(new Date().getMonth()),X=Array.from({length:91},(t,a)=>1970+a),K=["Janvier","Février","Mars","Avril","Mai","Juin","Juillet","Août","Septembre","Octobre","Novembre","Décembre"],$=(t,a=!1)=>{C(null),w(""),S(t||new Date().toISOString().split("T")[0]),j("09:00"),f("10:00"),y(a),A("#2563EB"),N(""),k(""),p(!0)},Q=t=>{C(t.id),w(t.title),S(t.start.split("T")[0]),!t.allDay&&t.start.includes("T")?(j(t.start.split("T")[1].substring(0,5)),t.end&&t.end.includes("T")?f(t.end.split("T")[1].substring(0,5)):f("10:00"),y(!1)):(j("09:00"),f("10:00"),y(!0)),A(t.color||"#2563EB"),N(t.description||""),k(t.location||""),m(null),p(!0)},Z=t=>{$(t.dateStr.split("T")[0],t.allDay)},ee=t=>{var n,l;const a=g.find(r=>r.id===t.event.id);m(a||{id:t.event.id,title:t.event.title,start:t.event.startStr,end:t.event.endStr,color:t.event.backgroundColor,description:(n=t.event.extendedProps)==null?void 0:n.description,location:(l=t.event.extendedProps)==null?void 0:l.location})},L=t=>{const a=t.event.id,n=t.event.startStr,l=t.event.endStr||void 0,r=!!t.event.allDay,d=B()||(typeof localStorage<"u"?localStorage.getItem("unifolder_user_id"):"")||"";!d||d==="default-user"||i(E=>E.map(I=>{if(I.id===a){const c={...I,start:n,end:l,allDay:r};return h.createCalendarEvent({id:c.id,userId:d,title:c.title,startDate:c.start,endDate:c.end||null,allDay:c.allDay?1:0,color:c.color||"#2563EB",description:c.description||"",location:c.location||""}).catch(ne=>{console.warn("[Calendar] Erreur déplacement événement D1:",ne)}),c}return I}))},te=t=>{L(t)},re=t=>{if(t.preventDefault(),!v.trim()||!x)return;let a=x,n=x;u||(a=`${x}T${z}:00`,n=`${x}T${O}:00`);const l=B()||(typeof localStorage<"u"?localStorage.getItem("unifolder_user_id"):"")||"";if(b){const r={id:b,title:v.trim(),start:a,end:u?void 0:n,allDay:u,color:_,description:T.trim()||void 0,location:M.trim()||void 0};i(d=>d.map(E=>E.id===b?r:E)),h.createCalendarEvent({id:r.id,userId:l,title:r.title,startDate:r.start,endDate:r.end||null,allDay:r.allDay?1:0,color:r.color,description:r.description||"",location:r.location||""}).catch(d=>{console.warn("[Calendar] Erreur mise à jour événement D1:",d)})}else{const r={id:"event-"+Date.now(),title:v.trim(),start:a,end:u?void 0:n,allDay:u,color:_,description:T.trim()||void 0,location:M.trim()||void 0};i(d=>[...d,r]),h.createCalendarEvent({id:r.id,userId:l,title:r.title,startDate:r.start,endDate:r.end||null,allDay:r.allDay?1:0,color:r.color,description:r.description||"",location:r.location||""}).catch(d=>{console.warn("[Calendar] Erreur création événement D1:",d)})}w(""),N(""),k(""),C(null),p(!1)},ae=t=>{i(a=>a.filter(n=>n.id!==t)),h.deleteCalendarEvent(t).catch(a=>{console.warn("[Calendar] Erreur suppression événement D1:",a)}),m(null)},F=(t,a)=>{if(U(t),W(a),D.current){const n=D.current.getApi(),l=(a+1).toString().padStart(2,"0");n.gotoDate(`${t}-${l}-01`)}};return e.jsxs("div",{className:"absolute inset-x-0 bottom-16 md:bottom-0 top-[62px] md:top-[66px] md:left-64 z-30 w-full md:w-[calc(100%-16rem)] bg-slate-50 dark:bg-[#070a13] text-slate-800 dark:text-slate-100 overflow-y-auto flex flex-col transition-colors duration-300",children:[e.jsxs("div",{className:"sticky top-0 z-40 px-3 sm:px-6 py-2.5 bg-white/95 dark:bg-[#0c1222]/95 backdrop-blur-md border-b border-slate-300 dark:border-slate-700 flex items-center justify-between shadow-xs",children:[e.jsxs("button",{onClick:V,className:"flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-xs rounded-xl border border-slate-300 dark:border-slate-600 shadow-2xs transition-all cursor-pointer active:scale-95",children:[e.jsx(ue,{className:"w-3.5 h-3.5"}),e.jsx("span",{children:"Retour"})]}),e.jsx("h1",{className:"text-sm sm:text-base font-bold text-slate-900 dark:text-white tracking-tight",children:"Calendrier"}),e.jsxs("button",{onClick:()=>$(),className:"flex items-center gap-1.5 px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs rounded-xl shadow-xs transition-all cursor-pointer active:scale-95 whitespace-nowrap",children:[e.jsx(xe,{className:"w-3.5 h-3.5"}),e.jsx("span",{className:"hidden sm:inline",children:"Créer un événement"}),e.jsx("span",{className:"sm:hidden",children:"Créer"})]})]}),e.jsxs("div",{className:"w-full max-w-6xl mx-auto px-3 sm:px-6 py-4 pb-24 md:pb-8 flex-1 flex flex-col",children:[e.jsxs("div",{className:"mb-4 bg-white dark:bg-[#0c1222] p-4 rounded-2xl border border-slate-300 dark:border-slate-700 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-4",children:[e.jsxs("div",{className:"flex items-center gap-3",children:[e.jsx("div",{className:"w-10 h-10 rounded-xl bg-indigo-600/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center border border-indigo-500/20 shadow-2xs",children:e.jsx(P,{className:"w-5 h-5"})}),e.jsxs("div",{children:[e.jsx("h2",{className:"text-base sm:text-lg font-bold text-slate-900 dark:text-white",children:"Planification"}),e.jsx("p",{className:"text-xs text-slate-500 dark:text-slate-400",children:"Consultez et planifiez vos événements et échéances"})]})]}),e.jsxs("div",{className:"flex items-center gap-2 flex-wrap justify-center",children:[e.jsx("span",{className:"text-xs font-semibold text-slate-600 dark:text-slate-300 hidden md:inline",children:"Accès rapide :"}),e.jsx("select",{value:J,onChange:t=>F(R,parseInt(t.target.value)),className:"px-2.5 py-1.5 bg-slate-50 dark:bg-[#070a13] text-slate-800 dark:text-white font-semibold text-xs rounded-xl border border-slate-300 dark:border-slate-600 shadow-2xs focus:border-indigo-500 focus:outline-none cursor-pointer",children:K.map((t,a)=>e.jsx("option",{value:a,children:t},a))}),e.jsx("select",{value:R,onChange:t=>F(parseInt(t.target.value),J),className:"px-2.5 py-1.5 bg-slate-50 dark:bg-[#070a13] text-slate-800 dark:text-white font-semibold text-xs rounded-xl border border-slate-300 dark:border-slate-600 shadow-2xs focus:border-indigo-500 focus:outline-none cursor-pointer",children:X.map(t=>e.jsx("option",{value:t,children:t},t))}),e.jsx("button",{onClick:()=>{const t=new Date;F(t.getFullYear(),t.getMonth())},className:"px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-xs rounded-xl border border-slate-300 dark:border-slate-600 shadow-2xs transition-all cursor-pointer active:scale-95",children:"Aujourd'hui"})]})]}),e.jsx("div",{className:"flex-1 bg-white dark:bg-[#0c1222] p-2 sm:p-4 rounded-2xl border border-slate-300 dark:border-slate-700 shadow-xs overflow-hidden min-h-[550px] custom-fullcalendar-container",children:e.jsx(oe,{ref:D,plugins:[le,de,ie],initialView:"dayGridMonth",locales:[se],locale:"fr",headerToolbar:{left:"prev,next today",center:"title",right:"dayGridMonth,timeGridWeek,timeGridDay"},events:g,editable:!0,selectable:!0,selectMirror:!0,dayMaxEvents:!0,dateClick:Z,eventClick:ee,eventDrop:L,eventResize:te,height:"100%",buttonText:{today:"Aujourd'hui",month:"Mois",week:"Semaine",day:"Jour"}})})]}),q&&e.jsx("div",{className:"fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fadeIn",children:e.jsxs("div",{className:"bg-[#FDFBF7] border-3 border-stone-900 rounded-2xl shadow-[6px_6px_0px_0px_#1c1917] w-full max-w-md p-5 text-stone-900 relative",children:[e.jsx("button",{onClick:()=>p(!1),className:"absolute top-3 right-3 p-1.5 text-stone-600 hover:text-stone-900 bg-stone-200 hover:bg-stone-300 rounded-xl border-2 border-stone-900 transition-all cursor-pointer",children:e.jsx(Y,{className:"w-4 h-4"})}),e.jsxs("h3",{className:"text-lg font-serif font-bold text-[#2D4A3E] mb-4 flex items-center gap-2",children:[e.jsx(P,{className:"w-5 h-5 text-[#18568A]"}),b?"Modifier l'événement":"Nouvel événement"]}),e.jsxs("form",{onSubmit:re,className:"space-y-3",children:[e.jsxs("div",{children:[e.jsx("label",{className:"block text-xs font-bold text-stone-700 mb-1",children:"Titre de l'événement *"}),e.jsx("input",{type:"text",required:!0,placeholder:"Ex: Examen, Réunion, Anniversaire...",value:v,onChange:t=>w(t.target.value),className:"w-full px-3 py-2 bg-white border-2 border-stone-900 rounded-xl font-medium text-sm focus:outline-none focus:ring-2 focus:ring-[#18568A]"})]}),e.jsxs("div",{children:[e.jsx("label",{className:"block text-xs font-bold text-stone-700 mb-1",children:"Date *"}),e.jsx("input",{type:"date",required:!0,value:x,onChange:t=>S(t.target.value),className:"w-full px-3 py-2 bg-white border-2 border-stone-900 rounded-xl font-medium text-sm focus:outline-none"})]}),e.jsxs("div",{className:"flex items-center gap-2 pt-1",children:[e.jsx("input",{type:"checkbox",id:"allDayCheck",checked:u,onChange:t=>y(t.target.checked),className:"w-4 h-4 accent-[#18568A] cursor-pointer"}),e.jsx("label",{htmlFor:"allDayCheck",className:"text-xs font-bold text-stone-800 cursor-pointer",children:"Toute la journée"})]}),!u&&e.jsxs("div",{className:"grid grid-cols-2 gap-2",children:[e.jsxs("div",{children:[e.jsx("label",{className:"block text-xs font-bold text-stone-700 mb-1",children:"Heure de début"}),e.jsx("input",{type:"time",value:z,onChange:t=>j(t.target.value),className:"w-full px-3 py-1.5 bg-white border-2 border-stone-900 rounded-xl font-medium text-xs focus:outline-none"})]}),e.jsxs("div",{children:[e.jsx("label",{className:"block text-xs font-bold text-stone-700 mb-1",children:"Heure de fin"}),e.jsx("input",{type:"time",value:O,onChange:t=>f(t.target.value),className:"w-full px-3 py-1.5 bg-white border-2 border-stone-900 rounded-xl font-medium text-xs focus:outline-none"})]})]}),e.jsxs("div",{children:[e.jsx("label",{className:"block text-xs font-bold text-stone-700 mb-1",children:"Couleur"}),e.jsx("div",{className:"flex items-center gap-2",children:he.map(t=>e.jsx("button",{type:"button",onClick:()=>A(t.value),className:`w-7 h-7 rounded-full border-2 border-stone-900 cursor-pointer transition-transform ${t.bg} ${_===t.value?"scale-125 ring-2 ring-stone-900":"opacity-80 hover:opacity-100"}`,title:t.name},t.value))})]}),e.jsxs("div",{children:[e.jsx("label",{className:"block text-xs font-bold text-stone-700 mb-1",children:"Lieu (optionnel)"}),e.jsx("input",{type:"text",placeholder:"Ex: Amphi 3, En ligne...",value:M,onChange:t=>k(t.target.value),className:"w-full px-3 py-1.5 bg-white border-2 border-stone-900 rounded-xl font-medium text-xs focus:outline-none"})]}),e.jsxs("div",{children:[e.jsx("label",{className:"block text-xs font-bold text-stone-700 mb-1",children:"Description (optionnelle)"}),e.jsx("textarea",{rows:2,placeholder:"Détails supplémentaires...",value:T,onChange:t=>N(t.target.value),className:"w-full px-3 py-1.5 bg-white border-2 border-stone-900 rounded-xl font-medium text-xs focus:outline-none resize-none"})]}),e.jsxs("div",{className:"flex items-center justify-end gap-2 pt-2",children:[e.jsx("button",{type:"button",onClick:()=>p(!1),className:"px-3 py-1.5 bg-stone-200 hover:bg-stone-300 text-stone-800 font-bold text-xs rounded-xl border-2 border-stone-900 cursor-pointer",children:"Annuler"}),e.jsx("button",{type:"submit",className:"px-4 py-1.5 bg-[#18568A] hover:bg-[#13436D] text-white font-bold text-xs rounded-xl border-2 border-stone-900 shadow-[2px_2px_0px_0px_#1c1917] cursor-pointer",children:b?"Mettre à jour":"Enregistrer"})]})]})]})}),s&&e.jsx("div",{className:"fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fadeIn",children:e.jsxs("div",{className:"bg-[#FDFBF7] border-3 border-stone-900 rounded-2xl shadow-[6px_6px_0px_0px_#1c1917] w-full max-w-sm p-5 text-stone-900 relative",children:[e.jsx("button",{onClick:()=>m(null),className:"absolute top-3 right-3 p-1.5 text-stone-600 hover:text-stone-900 bg-stone-200 hover:bg-stone-300 rounded-xl border-2 border-stone-900 transition-all cursor-pointer",children:e.jsx(Y,{className:"w-4 h-4"})}),e.jsxs("div",{className:"flex items-center gap-2 mb-3",children:[e.jsx("div",{className:"w-4 h-4 rounded-full border border-stone-900",style:{backgroundColor:s.color||"#2563EB"}}),e.jsx("h3",{className:"text-lg font-serif font-bold text-[#2D4A3E]",children:s.title})]}),e.jsxs("div",{className:"space-y-2 text-xs text-stone-700 mb-5",children:[e.jsxs("div",{className:"flex items-center gap-1.5 font-medium",children:[e.jsx(me,{className:"w-4 h-4 text-stone-500"}),e.jsxs("span",{children:[new Date(s.start).toLocaleDateString("fr-FR",{weekday:"long",day:"numeric",month:"long",year:"numeric"}),!s.allDay&&s.start.includes("T")&&` à ${s.start.split("T")[1].substring(0,5)}`]})]}),s.location&&e.jsxs("div",{className:"flex items-center gap-1.5 font-medium",children:[e.jsx(pe,{className:"w-4 h-4 text-stone-500"}),e.jsx("span",{children:s.location})]}),s.description&&e.jsx("div",{className:"p-2.5 bg-white border-2 border-stone-900 rounded-xl mt-2 text-stone-800",children:s.description})]}),e.jsxs("div",{className:"flex items-center justify-between pt-2 border-t border-stone-300 gap-2",children:[e.jsxs("div",{className:"flex items-center gap-2",children:[e.jsxs("button",{onClick:()=>ae(s.id),className:"flex items-center gap-1 px-3 py-1.5 bg-red-100 hover:bg-red-200 text-red-700 font-bold text-xs rounded-xl border-2 border-stone-900 cursor-pointer transition-colors",children:[e.jsx(be,{className:"w-3.5 h-3.5"}),e.jsx("span",{children:"Supprimer"})]}),e.jsxs("button",{onClick:()=>Q(s),className:"flex items-center gap-1 px-3 py-1.5 bg-[#18568A] hover:bg-[#13436D] text-white font-bold text-xs rounded-xl border-2 border-stone-900 shadow-[1px_1px_0px_0px_#1c1917] cursor-pointer transition-all active:translate-x-0.5 active:translate-y-0.5",children:[e.jsx(fe,{className:"w-3.5 h-3.5"}),e.jsx("span",{children:"Modifier"})]})]}),e.jsx("button",{onClick:()=>m(null),className:"px-4 py-1.5 bg-[#E8DFD0] hover:bg-[#D4C9B5] text-stone-900 font-bold text-xs rounded-xl border-2 border-stone-900 cursor-pointer",children:"Fermer"})]})]})}),e.jsx("style",{children:`
        .custom-fullcalendar-container .fc {
          font-family: inherit;
        }
        .custom-fullcalendar-container .fc-toolbar {
          flex-wrap: wrap;
          gap: 0.5rem;
          margin-bottom: 0.75rem !important;
        }
        .custom-fullcalendar-container .fc-toolbar-title {
          font-family: serif;
          font-weight: 700;
          color: #2D4A3E;
          font-size: 1.25rem !important;
        }
        .custom-fullcalendar-container .fc-button {
          background-color: #E8DFD0 !important;
          color: #1c1917 !important;
          border: 2px solid #1c1917 !important;
          border-radius: 0.75rem !important;
          font-weight: 700 !important;
          font-size: 0.75rem !important;
          padding: 0.35rem 0.65rem !important;
          box-shadow: 2px 2px 0px 0px #1c1917 !important;
          text-transform: capitalize !important;
          opacity: 1 !important;
        }
        .custom-fullcalendar-container .fc-button:hover {
          background-color: #D4C9B5 !important;
        }
        .custom-fullcalendar-container .fc-button-active {
          background-color: #18568A !important;
          color: #ffffff !important;
        }
        .custom-fullcalendar-container .fc-daygrid-day-number {
          font-weight: 700;
          color: #2D4A3E;
          text-decoration: none !important;
          font-size: 0.8rem;
          padding: 4px;
        }
        .custom-fullcalendar-container .fc-col-header-cell-cushion {
          font-weight: 700;
          color: #18568A;
          text-decoration: none !important;
          font-size: 0.85rem;
          text-transform: uppercase;
        }
        .custom-fullcalendar-container .fc-day-today {
          background-color: #FEF3C7 !important;
        }
        .custom-fullcalendar-container .fc-event {
          border-radius: 6px !important;
          font-weight: 600 !important;
          font-size: 0.75rem !important;
          padding: 2px 4px !important;
          cursor: pointer !important;
          border: 1px solid #1c1917 !important;
          box-shadow: 1px 1px 0px 0px #1c1917 !important;
        }
        .custom-fullcalendar-container .fc-theme-standard td,
        .custom-fullcalendar-container .fc-theme-standard th {
          border-color: #cbd5e1 !important;
        }
        .custom-fullcalendar-container .fc-scrollgrid {
          border-color: #94a3b8 !important;
        }

        /* Mode Sombre Spécifique pour FullCalendar */
        .dark .custom-fullcalendar-container .fc-toolbar-title {
          color: #ffffff !important;
        }
        .dark .custom-fullcalendar-container .fc-button {
          background-color: #1e293b !important;
          color: #ffffff !important;
          border: 2px solid #334155 !important;
          box-shadow: none !important;
        }
        .dark .custom-fullcalendar-container .fc-button:hover {
          background-color: #283852 !important;
        }
        .dark .custom-fullcalendar-container .fc-button-active {
          background-color: #2563eb !important;
          color: #ffffff !important;
          border-color: #3b82f6 !important;
        }
        .dark .custom-fullcalendar-container .fc-daygrid-day-number {
          color: #f8fafc !important;
        }
        .dark .custom-fullcalendar-container .fc-col-header-cell-cushion {
          color: #60a5fa !important;
        }
        .dark .custom-fullcalendar-container .fc-day-today {
          background-color: #162a45 !important;
        }
        .dark .custom-fullcalendar-container .fc-theme-standard td,
        .dark .custom-fullcalendar-container .fc-theme-standard th {
          border-color: #334155 !important;
        }
        .dark .custom-fullcalendar-container .fc-scrollgrid {
          border-color: #475569 !important;
        }
        .dark .custom-fullcalendar-container .fc-daygrid-day {
          background-color: #070a13;
        }
      `})]})};export{Ee as CalendarMenuView};
