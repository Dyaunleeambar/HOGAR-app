# Contabilidad del Hogar 🏠

App de escritorio para llevar la contabilidad de tu hogar.
Construida con **Electron** + **SQLite** (datos 100% locales).

---

## ✅ Requisitos

- [Node.js](https://nodejs.org/) v18 o superior (incluye npm)
- Windows 10/11 (también funciona en Mac y Linux)

---

## 🚀 Instalación y ejecución

```bash
# 1. Entrar a la carpeta del proyecto
cd hogar-app

# 2. Instalar dependencias (solo la primera vez, tarda ~2 min)
npm install

# 3. Ejecutar la aplicación
npm start
```

---

## 📦 Compilar instalador (.exe)

Si quieres generar un instalador para Windows:

```bash
npm run build
```

El instalador se genera en la carpeta `dist/`.

---

## 💾 ¿Dónde se guardan los datos?

La base de datos SQLite se guarda automáticamente en:

```
C:\Users\<TuUsuario>\AppData\Roaming\hogar-contabilidad\contabilidad.db
```

Los datos **persisten entre sesiones** y no se pierden al cerrar la app.

---

## ✨ Funcionalidades

- 📊 **Resumen mensual** — ingresos, egresos y balance con navegación por mes
- ➕ **Registrar transacciones** — con tipo, categoría, monto, fecha y descripción
- 📋 **Movimientos** — tabla filtrable y buscable con opción de eliminar
- 📈 **Gráficos** — torta de distribución, ranking por categoría y tendencia mensual
- 🏷️ **Categorías** — gestiona tus propias categorías de ingresos y egresos
- 📤 **Exportar CSV** — exporta todos tus datos a Excel/CSV con un click

---

## 🛠️ Estructura del proyecto

```
hogar-app/
├── package.json          ← Configuración del proyecto y dependencias
├── package-lock.json
└── src/
    ├── main.js           ← Proceso principal Electron + SQLite
    ├── preload.js        ← Puente seguro entre main y renderer
    ├── index.html        ← Interfaz principal
    ├── style.css         ← Estilos
    └── app.js            ← Lógica del frontend
```
