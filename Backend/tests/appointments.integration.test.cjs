const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { Client } = require("pg");
require("dotenv").config({ quiet: true });
const { baseUrl, crearCuentaPrueba, iniciarSesionPrueba, desactivarCuentaPrueba } = require("./helpers/auth-fixtures.cjs");
const { fechaLocal, sumarDias, instanteLocal } = require("../dist/shared/utils/dates");
const { huella, esSolapamiento } = require("../dist/modules/appointments/appointments.access");

test("Reservas: concurrencia, snapshots, acceso privado recuperable y permisos",
 { skip: process.env.BARBEROS_INTEGRATION !== "1", timeout: 90000 }, async () => {
  const u = new URL(process.env.DATABASE_URL);
  assert.equal(u.pathname, "/barberos"); assert.ok(["localhost","127.0.0.1","[::1]"].includes(u.hostname));
  const db = new Client({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:5000});
  const cuentas=[], perfiles=[], servicios=[], reservas=[];
  const secretos=[process.env.JWT_SECRET,process.env.DATABASE_URL];
  const tablas=["roles","users","services","barber_profiles","barber_services","weekly_work_intervals","schedule_blocks",
    "appointments","appointment_services","appointment_access_tokens"];
  const before={}; let tokenAdmin, count=0;
  const fecha=sumarDias(fechaLocal(),1);
  const key=()=>crypto.randomBytes(32).toString("base64url");
  function revisar(v){if(v&&typeof v==="object")for(const[k,x]of Object.entries(v)){
    assert.ok(!/password|hash/i.test(k),"No exponer hashes ni contraseñas");revisar(x);
  }}
  async function req(label,method,path,body,options={}){
    const r=await fetch(baseUrl+path,{method,headers:{
      ...(body===undefined?{}:{"Content-Type":"application/json"}),
      ...(options.admin?{Authorization:"Bearer "+tokenAdmin}:options.jwt?{Authorization:"Bearer "+options.jwt}:{}),
      ...(options.key?{"Idempotency-Key":options.key}:{}),...(options.access?{"X-Appointment-Token":options.access}:{})
    },body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(10000)});
    const text=await r.text(), data=text?(r.headers.get("content-type")?.includes("application/json")?JSON.parse(text):null):null;
    for(const secret of secretos.filter(Boolean))assert.ok(!text.includes(secret),"No exponer secretos previamente emitidos");
    if(options.key)assert.ok(!text.includes(options.key),"No exponer la clave de recuperación");
    revisar(data); count++; console.log(label+": HTTP "+r.status);return{r,data};
  }
  async function http(label,method,path,body,status,options={}){
    const v=await req(label,method,path,body,options);assert.equal(v.r.status,status,label);return v.data?.datos;
  }
  async function disponibilidad(profile,ids,date=fecha){
    return http("Disponibilidad","GET","/api/appointments/availability?date="+date+"&serviceIds="+ids.join(",")+
      (profile?"&barberId="+profile:""),undefined,200);
  }
  function datos(profile,ids,quote,minuto){
    return{serviceIds:ids,barberId:profile,startsAt:instanteLocal(fecha,minuto).toISOString(),quoteVersion:quote.quoteVersion,
      clientName:"Prueba Reserva",clientPhone:"+5491100000000",notes:"Observación ficticia"};
  }
  async function crear(label,body,k=key(),manual=false){
    const d=await http(label,"POST",manual?"/api/appointments":"/api/public/appointments",body,201,{key:k,admin:manual});
    reservas.push(d.appointment.id);return d;
  }
  try{
    await db.connect();for(const t of tablas)before[t]=(await db.query("SELECT * FROM "+t+" ORDER BY id")).rows;
    const admin=await crearCuentaPrueba(db,"ADMIN");cuentas.push(admin);
    const b1=await crearCuentaPrueba(db,"BARBER");cuentas.push(b1);
    const b2=await crearCuentaPrueba(db,"BARBER");cuentas.push(b2);
    secretos.push(...cuentas.map(c=>c.password));
    tokenAdmin=await iniciarSesionPrueba(admin);
    const tb1=await iniciarSesionPrueba(b1),tb2=await iniciarSesionPrueba(b2);
    for(const c of[b1,b2]){
      const p=await http("Perfil ficticio","POST","/api/barbers",{userId:c.id,displayName:"Prueba Reserva"},201,{admin:true});
      perfiles.push(p.id);
    }
    const [p1,p2]=perfiles;
    const marca=crypto.randomUUID();
    const s1=await http("Servicio 0.10","POST","/api/services",{name:"Corte reservas "+marca,price:"0.10",durationMin:30},201,{admin:true});servicios.push(s1.id);
    const s2=await http("Servicio 0.20","POST","/api/services",{name:"Barba reservas "+marca,price:"0.20",durationMin:30},201,{admin:true});servicios.push(s2.id);
    const intervals=Array.from({length:7},(_,i)=>({weekday:i+1,start:"09:00",end:"18:00"}));
    for(const id of perfiles){
      await http("Asignar servicios","PUT","/api/barbers/"+id+"/services",{serviceIds:servicios},200,{admin:true});
      const agenda=await http("Agenda inicial","GET","/api/barbers/"+id+"/schedule",undefined,200,{admin:true});
      await http("Semana de prueba","PUT","/api/barbers/"+id+"/schedule",{version:agenda.version,intervals},200,{admin:true});
    }
    const q=await disponibilidad(p1,servicios), q1=await disponibilidad(p1,[s1.id]);
    assert.equal(q.totalPrice,"0.30");assert.equal(q.totalDurationMin,60);assert.equal(q.considersAppointments,true);
    const body=datos(p1,servicios,q,540);
    const race=await Promise.all([req("Cliente simultáneo A","POST","/api/public/appointments",body,{key:key()}),
      req("Cliente simultáneo B","POST","/api/public/appointments",body,{key:key()})]);
    assert.deepEqual(race.map(x=>x.r.status).sort(),[201,409]);
    const first=race.find(x=>x.r.status===201).data.datos;reservas.push(first.appointment.id);
    assert.equal(first.appointment.totalPrice,"0.30");
    assert.equal(Date.parse(first.appointment.endsAt)-Date.parse(first.appointment.startsAt),60*60000);
    assert.ok(!Object.hasOwn(first.appointment,"notes"));assert.notEqual(first.appointment.clientPhone,body.clientPhone);
    const consecutive=await crear("Turno consecutivo",datos(p1,servicios,q,600));
    const parallel=await crear("Otro barbero simultáneo",datos(p2,servicios,q,540));
    assert.equal(parallel.appointment.startsAt,first.appointment.startsAt);

    const anyQ=await disponibilidad(null,[s1.id]);
    const any=await crear("Cualquier barbero",datos(null,[s1.id],anyQ,660));
    assert.equal(any.appointment.barber.id,[...perfiles].sort()[0]);

    const idemKey=key(), idemBody=datos(p1,[s1.id],q1,720);
    const replays=await Promise.all([req("Confirmación idempotente A","POST","/api/public/appointments",idemBody,{key:idemKey}),
      req("Confirmación idempotente B","POST","/api/public/appointments",idemBody,{key:idemKey})]);
    assert.deepEqual(replays.map(x=>x.r.status).sort(),[200,201]);
    const initial=replays.find(x=>x.r.status===201).data.datos;
    const recovered=replays.find(x=>x.r.status===200).data.datos;
    reservas.push(initial.appointment.id);
    assert.equal(initial.appointment.id,recovered.appointment.id);
    assert.notEqual(initial.managementToken,recovered.managementToken);
    for(const t of[initial.managementToken,recovered.managementToken]){
      await http("Acceso válido tras respuesta perdida","GET","/api/public/appointments/"+initial.appointment.id,undefined,200,{access:t});
    }
    const stored=(await db.query("SELECT request_key_hash FROM appointments WHERE id=$1",[initial.appointment.id])).rows[0];
    assert.ok(stored.request_key_hash===huella(idemKey));
    assert.equal((await db.query("SELECT count(*)::int AS n FROM appointments WHERE request_key_hash=$1",[huella(idemKey)])).rows[0].n,1);
    const storedTokens=(await db.query("SELECT token_hash FROM appointment_access_tokens WHERE appointment_id=$1",[initial.appointment.id])).rows;
    assert.ok(storedTokens.some(x=>x.token_hash===huella(recovered.managementToken)));
    assert.ok(storedTokens.every(x=>x.token_hash!==initial.managementToken&&x.token_hash!==recovered.managementToken));
    await http("Clave repetida con datos distintos","POST","/api/public/appointments",{...idemBody,clientName:"Otro dato ficticio"},409,{key:idemKey});

    await http("Token privado inválido","GET","/api/public/appointments/"+initial.appointment.id,undefined,404,{access:key()});
    await http("Sin token privado","GET","/api/public/appointments/"+initial.appointment.id,undefined,404);
    await http("Token de otro turno rechazado","GET","/api/public/appointments/"+parallel.appointment.id,undefined,404,{access:initial.managementToken});
    await db.query("UPDATE appointment_access_tokens SET expires_at=now()-interval '1 second' WHERE token_hash=$1",[huella(recovered.managementToken)]);
    await http("Token privado vencido","GET","/api/public/appointments/"+initial.appointment.id,undefined,404,{access:recovered.managementToken});
    await http("El acceso original sigue válido","GET","/api/public/appointments/"+initial.appointment.id,undefined,200,{access:initial.managementToken});


    const anyRaceBody=datos(null,[s1.id],q1,780);
    const anyRace=await Promise.all([
      req("Cualquier barbero simultáneo A","POST","/api/public/appointments",anyRaceBody,{key:key()}),
      req("Cualquier barbero simultáneo B","POST","/api/public/appointments",anyRaceBody,{key:key()}),
    ]);
    assert.ok(anyRace.every(x=>x.r.status===201));
    for(const x of anyRace)reservas.push(x.data.datos.appointment.id);
    assert.equal(new Set(anyRace.map(x=>x.data.datos.appointment.barber.id)).size,2);

    await http("Cambio de catálogo ficticio","PATCH","/api/services/"+s1.id,{name:"Corte modificado "+marca,price:"0.15",durationMin:45},200,{admin:true});
    const historical=await http("Snapshot histórico conservado","GET","/api/public/appointments/"+first.appointment.id,undefined,200,{access:first.managementToken});
    assert.equal(historical.totalPrice,"0.30");assert.equal(historical.totalDurationMin,60);
    assert.equal(historical.services[0].price,"0.10");assert.equal(historical.services[0].name,s1.name);
    const replayAfterChange=await http("Reintento conserva contrato antiguo","POST","/api/public/appointments",idemBody,200,{key:idemKey});
    assert.equal(replayAfterChange.appointment.id,initial.appointment.id);
    await http("Nueva confirmación con cotización vieja","POST","/api/public/appointments",datos(p1,[s1.id],q1,840),409,{key:key()});
    const fresh=await disponibilidad(p1,[s1.id]);
    const later=await crear("Confirmar precio vigente",datos(p1,[s1.id],fresh,840));
    assert.equal(later.appointment.totalPrice,"0.15");assert.equal(later.appointment.totalDurationMin,45);
    const manual=await crear("Reserva manual ADMIN",datos(p1,[s1.id],fresh,960),key(),true);
    assert.equal((await db.query("SELECT created_by_user_id FROM appointments WHERE id=$1",[manual.appointment.id])).rows[0].created_by_user_id,admin.id);
    await http("Reserva manual BARBER prohibida","POST","/api/appointments",datos(p1,[s1.id],fresh,1020),403,{jwt:tb1,key:key()});

    const privateInternal=await http("Detalle ADMIN","GET","/api/appointments/"+first.appointment.id,undefined,200,{admin:true});
    assert.equal(privateInternal.clientPhone,body.clientPhone);
    await http("Listado general sin token","GET","/api/appointments",undefined,401);
    await http("Listado general BARBER","GET","/api/appointments",undefined,403,{jwt:tb1});
    const general=await http("Listado ADMIN por fecha","GET","/api/appointments?date="+fecha+"&barberId="+p1,undefined,200,{admin:true});
    assert.ok(general.some(t=>t.id===initial.appointment.id));
    const own=await http("Agenda propia BARBER","GET","/api/appointments/me?date="+fecha,undefined,200,{jwt:tb1});
    assert.ok(own.every(t=>t.barber.id===p1));
    await http("No cambiar filtro de agenda propia","GET","/api/appointments/me?barberId="+p2,undefined,400,{jwt:tb1});
    await http("BARBER no gestiona ajenos","PATCH","/api/appointments/"+parallel.appointment.id+"/status",{status:"COMPLETED"},403,{jwt:tb1});
    await http("No completar antes del fin","PATCH","/api/appointments/"+later.appointment.id+"/status",{status:"COMPLETED"},409,{jwt:tb1});

    const agenda=await http("Leer versión para cambiar jornada","GET","/api/barbers/"+p1+"/schedule",undefined,200,{admin:true});
    await http("No invalidar turnos mediante jornada","PUT","/api/barbers/"+p1+"/schedule",{version:agenda.version,intervals:[]},409,{admin:true});
    await http("No bloquear turnos confirmados","POST","/api/barbers/"+p1+"/blocks",{date:fecha},409,{admin:true});
    await http("No desactivar perfil con reservas","DELETE","/api/barbers/"+p1,undefined,409,{admin:true});

    const beforeCancel=await disponibilidad(p1,[s1.id]);
    assert.ok(!beforeCancel.slots.some(s=>s.startsAt===body.startsAt));
    await http("Cancelación pública","POST","/api/public/appointments/"+first.appointment.id+"/cancel",undefined,200,{access:first.managementToken});
    const afterCancel=await disponibilidad(p1,[s1.id]);
    assert.ok(afterCancel.slots.some(s=>s.startsAt===body.startsAt));
    await http("Cancelación repetida idempotente","POST","/api/public/appointments/"+first.appointment.id+"/cancel",undefined,200,{access:first.managementToken});
    const legacy=await http("Disponibilidad anterior reutilizada","GET","/api/barbers/"+p1+"/availability?date="+fecha+"&serviceId="+s1.id,undefined,200);
    assert.equal(legacy.considersAppointments,true);
    await http("Cancelación administrativa","POST","/api/appointments/"+later.appointment.id+"/cancel",undefined,200,{admin:true});
    await http("BARBER no cancela administrativamente","POST","/api/appointments/"+parallel.appointment.id+"/cancel",undefined,403,{jwt:tb2});

    const now=Date.now();
    await db.query("UPDATE appointments SET starts_at=$1,ends_at=$2 WHERE id=$3",
      [new Date(now-90*60000),new Date(now-30*60000),consecutive.appointment.id]);
    await http("No cancelar después de iniciar","POST","/api/public/appointments/"+consecutive.appointment.id+"/cancel",undefined,409,{access:consecutive.managementToken});
    await http("BARBER completa turno propio","PATCH","/api/appointments/"+consecutive.appointment.id+"/status",{status:"COMPLETED"},200,{jwt:tb1});
    await http("No cambiar un estado final","PATCH","/api/appointments/"+consecutive.appointment.id+"/status",{status:"NO_SHOW"},409,{admin:true});
    await db.query("UPDATE appointments SET starts_at=$1,ends_at=$2 WHERE id=$3",
      [new Date(now-240*60000),new Date(now-195*60000),manual.appointment.id]);
    await http("ADMIN marca NO_SHOW","PATCH","/api/appointments/"+manual.appointment.id+"/status",{status:"NO_SHOW"},200,{admin:true});

    await db.query("BEGIN");let exclusion;
    try{
      await db.query(`INSERT INTO appointments (id,client_name,client_phone,barber_id,starts_at,ends_at,total_duration_min,total_price,
        request_key_hash,request_payload_hash,management_expires_at,updated_at)
        SELECT $1,'Prueba GiST','+5491100000000',barber_id,starts_at,ends_at,total_duration_min,total_price,$2,request_payload_hash,
        management_expires_at,now() FROM appointments WHERE id=$3`,
        [crypto.randomUUID(),huella(key()),parallel.appointment.id]);
    }catch(e){exclusion=e;}finally{await db.query("ROLLBACK");}
    assert.equal(exclusion?.code,"23P01");assert.ok(esSolapamiento(exclusion));
    console.log("Restricción GiST independiente de la API: SQLSTATE 23P01 confirmado");

    for(const invalid of [
      {...datos(p1,[s1.id],fresh,900),price:"1.00"},
      {...datos(p1,[s1.id],fresh,900),status:"COMPLETED"},
      {...datos(p1,[s1.id],fresh,900),serviceIds:[s1.id,s1.id]},
      {...datos(p1,[s1.id],fresh,900),clientPhone:"123"},
      {...datos(p1,[s1.id],fresh,900),clientName:" "},
      {...datos(p1,[s1.id],fresh,900),startsAt:instanteLocal(sumarDias(fechaLocal(),8),900).toISOString()},
      {...datos(p1,[s1.id],fresh,900),startsAt:new Date(Date.now()-60000).toISOString().replace(/:\d\d\.\d\d\dZ$/,":00.000Z")},
    ])await http("Validación de reserva","POST","/api/public/appointments",invalid,400,{key:key()});
    await http("Clave de idempotencia requerida","POST","/api/public/appointments",datos(p1,[s1.id],fresh,900),400);
    await http("Disponibilidad fuera de 7 días","GET","/api/appointments/availability?date="+sumarDias(fechaLocal(),8)+"&serviceIds="+s1.id,undefined,400);
    await http("Ruta antigua respeta 7 días","GET","/api/barbers/"+p1+"/availability?date="+sumarDias(fechaLocal(),8)+"&serviceId="+s1.id,undefined,400);

    for(const tabla of tablas){
      let rows;
      if(tabla==="users")rows=(await db.query("SELECT * FROM users WHERE NOT(id=ANY($1::uuid[])) ORDER BY id",[cuentas.map(c=>c.id)])).rows;
      else if(tabla==="services")rows=(await db.query("SELECT * FROM services WHERE NOT(id=ANY($1::uuid[])) ORDER BY id",[servicios])).rows;
      else if(tabla==="barber_profiles")rows=(await db.query("SELECT * FROM barber_profiles WHERE NOT(id=ANY($1::uuid[])) ORDER BY id",[perfiles])).rows;
      else if(["barber_services","weekly_work_intervals","schedule_blocks","appointments"].includes(tabla))
        rows=(await db.query("SELECT * FROM "+tabla+" WHERE NOT(barber_id=ANY($1::uuid[])) ORDER BY id",[perfiles])).rows;
      else if(["appointment_services","appointment_access_tokens"].includes(tabla))
        rows=(await db.query("SELECT * FROM "+tabla+" WHERE NOT(appointment_id=ANY($1::uuid[])) ORDER BY id",[reservas])).rows;
      else rows=(await db.query("SELECT * FROM "+tabla+" ORDER BY id")).rows;
      assert.ok(JSON.stringify(rows)===JSON.stringify(before[tabla]),"Datos preexistentes intactos: "+tabla);
    }
    console.log("Peticiones de reservas verificadas: "+count);
  }finally{
    try{
      await db.query("UPDATE appointments SET status='CANCELLED',cancelled_at=now() WHERE barber_id=ANY($1::uuid[])",[perfiles]);
      for(const t of["barber_services","weekly_work_intervals","schedule_blocks"])await db.query("UPDATE "+t+" SET active=false WHERE barber_id=ANY($1::uuid[])",[perfiles]);
      await db.query("UPDATE barber_profiles SET active=false WHERE id=ANY($1::uuid[])",[perfiles]);
      await db.query("UPDATE services SET active=false WHERE id=ANY($1::uuid[])",[servicios]);
      for(const c of cuentas)await desactivarCuentaPrueba(db,c);
    }finally{await db.end();}
  }
});
