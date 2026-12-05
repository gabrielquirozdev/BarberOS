const {test}=require("node:test");
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const {ZodError}=require("zod");
const {fechaReservable}=require("../src/shared/utils/booking.rules.ts");
const {validarInicio}=require("../src/modules/appointments/appointments.availability.ts");
const {esquemaReserva,esquemaSecreto,esquemaEstadoTurno,esquemaFiltrosTurnos}=require("../src/modules/appointments/appointments.schemas.ts");
const {huella,esSolapamiento}=require("../src/modules/appointments/appointments.access.ts");
const base={serviceIds:[crypto.randomUUID()],barberId:null,startsAt:"2026-12-03T09:00:00-03:00",
 quoteVersion:"a".repeat(64),clientName:"Prueba",clientPhone:"+54 (911) 0000-0000"};
test("Ventana: hoy y siete fechas locales hacia adelante, no ocho",()=>{
 const ahora=new Date("2026-12-02T12:00:00Z");
 assert.equal(fechaReservable("2026-12-02",ahora),true);
 assert.equal(fechaReservable("2026-12-09",ahora),true);
 assert.equal(fechaReservable("2026-12-10",ahora),false);
 assert.equal(fechaReservable("2026-12-01",ahora),false);
});
test("Inicio debe ser futuro y fecha válida para el negocio",()=>{
 assert.throws(()=>validarInicio(new Date("2026-12-02T11:00:00Z"),new Date("2026-12-02T12:00:00Z")));
 assert.doesNotThrow(()=>validarInicio(new Date("2026-12-03T12:00:00Z"),new Date("2026-12-02T12:00:00Z")));
});
test("Normalización de teléfono e instante UTC",()=>{
 const dato=esquemaReserva.parse(base);
 assert.equal(dato.clientPhone,"+5491100000000");
 assert.equal(dato.startsAt.toISOString(),"2026-12-03T12:00:00.000Z");
 assert.equal(dato.notes,null);
});
for(const [label,cambio]of[
 ["precio",{totalPrice:"0.01"}],["duración",{totalDurationMin:1}],["estado",{status:"COMPLETED"}],
 ["finalización",{endsAt:"2026-12-03T10:00:00Z"}],["servicios duplicados",{serviceIds:[base.serviceIds[0],base.serviceIds[0]]}],
 ["servicios vacíos",{serviceIds:[]}],["más de cinco servicios",{serviceIds:Array.from({length:6},()=>crypto.randomUUID())}],
 ["nombre vacío",{clientName:" "}],["teléfono inválido",{clientPhone:"123"}],["observación extensa",{notes:"x".repeat(501)}],
 ["segundos",{startsAt:"2026-12-03T09:00:01-03:00"}],["fecha sin zona",{startsAt:"2026-12-03T09:00:00"}],
])test("Zod rechaza "+label,()=>assert.throws(()=>esquemaReserva.parse({...base,...cambio}),ZodError));
test("Clave aleatoria y hash: formatos separados y sin texto plano",()=>{
 const key=crypto.randomBytes(32).toString("base64url");
 assert.ok(esquemaSecreto.parse(key)===key);
 assert.match(huella(key),/^[a-f0-9]{64}$/);
 assert.ok(huella(key)!==key);
 assert.throws(()=>esquemaSecreto.parse("clave-corta"),ZodError);
});
test("Transiciones no permiten cancelación por la ruta de estado",()=>{
 assert.equal(esquemaEstadoTurno.parse({status:"NO_SHOW"}).status,"NO_SHOW");
 assert.throws(()=>esquemaEstadoTurno.parse({status:"CANCELLED"}),ZodError);
 assert.throws(()=>esquemaEstadoTurno.parse({status:"RESERVED"}),ZodError);
});
test("Rangos administrativos limitados y filtros coherentes",()=>{
 assert.throws(()=>esquemaFiltrosTurnos.parse({from:"2026-12-01",to:"2027-02-01"}),ZodError);
 assert.throws(()=>esquemaFiltrosTurnos.parse({date:"2026-12-02",from:"2026-12-02"}),ZodError);
 assert.throws(()=>esquemaFiltrosTurnos.parse({limite:"101"}),ZodError);
});
test("Reconocer exclusión GiST anidada, sin confundir otros errores",()=>{
 assert.equal(esSolapamiento({meta:{driverAdapterError:{cause:{originalCode:"23P01"}}}}),true);
 assert.equal(esSolapamiento({code:"P2002"}),false);
});
