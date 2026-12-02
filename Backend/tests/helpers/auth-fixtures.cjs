const crypto = require("node:crypto");
const { hash, argon2id } = require("argon2");

async function crearCuentaPrueba(db, roleName) {
  const role = (await db.query("SELECT id FROM roles WHERE name=$1", [roleName])).rows[0];
  if (!role) throw new Error("Falta un rol requerido para las pruebas");
  const id = crypto.randomUUID();
  const email = "auth-test-" + crypto.randomUUID() + "@example.com";
  const password = crypto.randomBytes(24).toString("base64url");
  const passwordHash = await hash(password, {
    type: argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1,
  });
  await db.query(
    "INSERT INTO users (id,name,surname,email,password_hash,enabled,role_id,updated_at) VALUES ($1,$2,$3,$4,$5,true,$6,now())",
    [id, "Prueba JWT", "Integracion", email, passwordHash, role.id],
  );
  return { id, email, password };
}

async function iniciarSesionPrueba(cuenta) {
  const r = await fetch("http://127.0.0.1:3000/api/auth/login", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: cuenta.email, password: cuenta.password }),
    signal: AbortSignal.timeout(10000),
  });
  if (r.status !== 200) throw new Error("No se pudo autenticar la cuenta de prueba");
  const data = await r.json();
  return data.datos.accessToken;
}

async function desactivarCuentaPrueba(db, cuenta) {
  await db.query("UPDATE users SET enabled=false WHERE id=$1 AND email=$2", [cuenta.id, cuenta.email]);
}
module.exports = { crearCuentaPrueba, iniciarSesionPrueba, desactivarCuentaPrueba };
