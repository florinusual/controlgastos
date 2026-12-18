# Control de gastos

App web instalable (PWA) para llevar tus tarjetas de crédito, lo que separas en cada quincena, y tus movimientos. Mismo formato que el Diario de Lectura: fondo blanco con negro, verde bandera y verde pasto. Los datos se guardan en el teléfono y se respaldan en **Firebase** (Firestore) con tu cuenta de Google.

## Secciones

### Crédito
- Registras cada tarjeta: nombre, día de corte, día límite de pago, deuda actual, el mes del primer corte y **cuándo separas el pago**: **después del corte** (en las quincenas entre el corte y la fecha límite) o **antes del corte** (mes corriente, por ejemplo un pago domiciliado: en las dos quincenas del mes hasta el día de corte).
- Por mes de corte, cada tarjeta se ve como una tarjeta dibujada (dos por fila) con su nombre, deuda y pago del corte. Debajo: avance de lo separado, ✎ para editar sus datos, y las fechas de corte y límite.
- Marcas en la esquina: **✓** pagada; **círculo amarillo** con apartado y aún sin pagar. **Bloqueada** (gris, con candado) si en ese corte no tiene deuda, pago capturado ni compras.
- Al tocarla se abre una ventana flotante (bloquea el fondo; se cierra con **Listo**) con todo el corte:
  - el **pago del corte** y lo que separas a mano en cada una de las **dos quincenas** (no se calcula ni se ajusta solo);
  - **Ya pagué la tarjeta**, la **fecha real de pago** y el **monto pagado** (si pagas después del límite se marca el atraso);
  - Editar tarjeta e Historial.
- **Deuda final = deuda actual − monto pagado.** El mes siguiente, **deuda actual = deuda final anterior + compras anotadas con la tarjeta en ese corte + intereses del mes**. Las compras de un corte son las salidas en Movimientos con esa tarjeta, con fecha después del corte anterior y hasta el día de corte. En el primer mes no se suman porque la deuda inicial ya las incluye.
- Historial por tarjeta: deuda de cada corte y, en **Ver compras**, el desglose de las compras sumadas con el rango de fechas del corte. Muestra hasta el corte de tu compra más reciente (marcado como corte próximo), las compras que no se suman (primer mes y anteriores) y los pagos por Mov Interbancario. Tocar una compra la abre para editarla.

### Débito
- Registras cada tarjeta de débito con el saldo que tiene a una fecha. **Saldo actual = saldo inicial − salidas + entradas** desde esa fecha. Cuentan las entradas y salidas anotadas con esa tarjeta y los movimientos interbancarios donde es origen o destino. No tiene cortes ni quincenas.
- Se ve por mes (**Movimientos de …**), con tarjetas dibujadas de dos por fila. Debajo de cada una: cuántos movimientos tuvo en el mes y ✎ para editarla.
- Al tocarla se abre una ventana flotante con el saldo al inicio del mes, el saldo actual (o al cierre), entradas, salidas y el desglose de todos los movimientos del mes.
- Ahí están los botones **＋ Entrada** y **− Salida** (con la tarjeta ya elegida: monto, concepto, fecha y hora) y **⇄ Mov interbancario**. Tocar un movimiento del desglose lo abre para editarlo o borrarlo.
- **⇄ Mov interbancario**: monto, **De** (efectivo o débito), **A** (efectivo, débito o el pago de una tarjeta de crédito), detalle, fecha y hora. Resta del origen y suma al destino si es débito. No cuenta como gasto ni ingreso. Si el destino es una tarjeta de crédito, su deuda se baja con **Ya pagué la tarjeta** en Crédito.

### Quincenas
Para cada día de pago (14 y penúltimo día del mes) muestra cuánto separar en total y de qué tarjetas. En cada tarjeta escribes el monto que apartas y la marcas cuando ya lo separaste; es el mismo dato de la ventana de Crédito. Cuando las dos quincenas de un corte tienen monto y están marcadas, el **Pago del corte** se llena solo con la suma. **Ya pagué la tarjeta** se marca a mano en Crédito.

### Movimientos (de la Libreta de bolsillo)
- **Salida** y **Entrada**: monto, concepto, fecha, hora y de dónde se pagó (o a dónde entró), elegido de una lista: **Efectivo** (no afecta tarjetas) o una **tarjeta de crédito** (la salida se suma a la deuda de su corte). Las entradas y salidas de débito se anotan desde su tarjeta en **Débito**; si tocas aquí un movimiento de débito, se abre el formulario de su tarjeta.
- Los movimientos de débito e interbancarios también aparecen aquí; al tocarlos se abre su formulario para editarlos o borrarlos.
- Los movimientos se quedan documentados en la app: debajo del formulario se filtran por mes (**Movimientos de …**), con el total de salidas y entradas y la lista por día. Todos se pueden editar o borrar.

## Sincronización con tu cuenta de Google

- Todo se guarda al instante en el teléfono, aunque no haya internet.
- Con sesión de Google, cada cambio se sube en seguida a tu nube (Firestore del proyecto `controlgastos-florinusual`). Lo que cambie en la nube baja solo mientras la app está abierta. Además revisa todo al abrirla, al volver a ella, al regresar el internet y cada 5 minutos.
- Arriba a la derecha, en todas las pestañas, está el indicador: amarillo **Conectando…** / **Sincronizando…**, verde **Sincronizado 10:32**, rojo **Sin conexión**, **Error al sincronizar** o **Inicia sesión** (si tu sesión se cerró), y gris **Sin sesión**. Al tocarlo se abre **Cuenta y sincronización**.
- En **Cuenta y sincronización** ves cuántas tarjetas de crédito y de débito, cortes y movimientos hay en el teléfono y en tu nube. **Sincronizar ahora** vuelve a leer toda tu nube, baja lo que falte y sube lo del teléfono, sin borrar nada, y te dice cuántos elementos nuevos bajó.
- Al juntar teléfono y nube gana el cambio más reciente. Lo que borras se marca como borrado (no se elimina), para que el borrado llegue a tus otros dispositivos.
- Protección: si la dirección de la app deja de existir o responde con error, la app instalada sigue abriendo con la copia guardada en el teléfono.

## Publicar en Firebase Hosting desde Google Cloud Shell

Rutas en Cloud Shell:
- **Carpeta donde se sube el zip:** `/home/florinusual/controlgastos/`
- **Carpeta de despliegue** (la que tiene `firebase.json`): `/home/florinusual/app-controlgastos/controlgastos`

Pasos para cada versión (cambia `controlgastos-v21.zip` por el nombre del zip nuevo):

1. Abre <https://shell.cloud.google.com> con la cuenta de Google dueña del proyecto y sube el zip con **⋮** → **Subir** a `/home/florinusual/controlgastos/`.
2. Descomprime en la carpeta de despliegue. El zip trae la carpeta `controlgastos` adentro, por eso el destino es `app-controlgastos`:
   ```
   unzip -o /home/florinusual/controlgastos/controlgastos-v21.zip -d /home/florinusual/app-controlgastos
   ```
3. Entra a la carpeta de despliegue y revisa la versión:
   ```
   cd /home/florinusual/app-controlgastos/controlgastos
   grep "var VERSION" sw.js
   ```
4. Publica y espera a que diga `Deploy complete!`:
   ```
   firebase deploy --only hosting --project controlgastos-florinusual
   ```
5. Confirma lo publicado:
   ```
   curl -s https://controlgastos-florinusual.firebaseapp.com/sw.js | grep "var VERSION"
   ```

Si la herramienta `firebase` no existe: `npm install -g firebase-tools`. Si pide sesión: `firebase login --no-localhost`. Las reglas de Firestore solo se publican si cambian: `firebase deploy --only firestore:rules --project controlgastos-florinusual`.

La app queda en <https://controlgastos-florinusual.firebaseapp.com> (también en <https://controlgastos-florinusual.web.app>). En iPhone usa la dirección **firebaseapp.com**: es el mismo dominio del inicio de sesión de Google y evita problemas para entrar. Estos dominios ya están autorizados en Firebase.


## Instalarla

- **Android (Chrome):** menú ⋮ → **Instalar app**.
- **iPhone/iPad (Safari):** **Compartir** → **Agregar a inicio**.

Al iniciar sesión con tu misma cuenta de Google se bajan todos tus datos de la nube.

## Datos en Firestore

```
users/{uid}/cards/{id}        nombre, diaCorte, diaPago, deudaInicial, mesInicial, color, separar (antes|despues), upd
users/{uid}/periodos/{cardId}_{YYYY-MM}
                              pagoMes, ajuste (intereses del mes), q1Monto, q1, q1Fecha, q2Monto, q2, q2Fecha,
                              pagado, fechaReal, montoPagado, upd
users/{uid}/movs/{id}         tipo (gasto|ingreso|transfer), monto, concepto, metodo, cardId, debitoId,
                              origen y destino (solo transfer: efectivo | deb:{id} | tc:{id}), fecha, hora, upd (anotado: ya no se usa)
users/{uid}/debito/{id}       nombre, saldoInicial, fechaInicial, color, upd
users/{uid}/super/{id}        tienda, nombre, cant, comprado, upd (la pestaña Súper ya no se muestra; los datos se conservan)
Borrados: {id, _del: true, upd}
```

## Probarla en local

```
python3 -m http.server 8000
```

y abre `http://localhost:8000`.
