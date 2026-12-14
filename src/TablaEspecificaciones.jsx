import React, { useEffect, useMemo, useState } from 'react';
import './TablaEspecificaciones.css';

const POR_PAGINA = 10;

const normalizar = (t) =>
  String(t ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// Columnas de la tabla. "claves" son fragmentos que se buscan en el
// encabezado de la hoja (sin acentos ni mayúsculas).
const COLUMNAS = [
  { id: 'tema', titulo: 'Tema', claves: ['tema', 'area'] },
  { id: 'contenido', titulo: 'Contenido específico', claves: ['contenido'] },
  { id: 'instrumento', titulo: 'Instrumento', claves: ['instrum', 'instrumento', 'modalidad'] },
  { id: 'anamnesis', titulo: 'Anamnesis', claves: ['anamnesis'], pct: true },
  { id: 'examen', titulo: 'Examen físico', claves: ['fisico', 'examen'], pct: true },
  { id: 'dx', titulo: 'Manejo dx', claves: ['dx', 'diagnos'], pct: true },
  { id: 'tx', titulo: 'Manejo tx', claves: ['tx', 'terapeu', 'tratamiento'], pct: true },
  { id: 'comunicacion', titulo: 'Comunicación', claves: ['comunicac'], pct: true },
  { id: 'habilidades', titulo: 'Habilidades', claves: ['habilidad'], pct: true },
  { id: 'paciente', titulo: 'Paciente', claves: ['paciente'] },
  { id: 'insumos', titulo: 'Insumos', claves: ['insumo'] }
];

// "30%", "33,3%", 0.3 y 30 -> número entre 0 y 100. Vacío -> null.
const aPorcentaje = (v) => {
  const texto = String(v ?? '').trim();
  if (!texto) return null;
  const n = parseFloat(texto.replace('%', '').replace(',', '.'));
  if (isNaN(n)) return null;
  return !texto.includes('%') && n > 0 && n <= 1 ? n * 100 : n;
};

const mostrarPct = (n) =>
  n === null ? '—' : `${(Math.round(n * 10) / 10).toLocaleString('es-AR')}%`;

const leerFilas = (datos) => {
  if (!datos.length) return [];
  const encabezados = Object.keys(datos[0]);
  const usados = new Set();
  const mapa = {};
  COLUMNAS.forEach((col) => {
    const h = encabezados.find(
      (e) => !usados.has(e) && col.claves.some((c) => normalizar(e).includes(c))
    );
    if (h) {
      mapa[col.id] = h;
      usados.add(h);
    }
  });

  let temaAnterior = ''; // celdas combinadas en la columna Tema
  return datos
    .map((original) => {
      const fila = { original };
      COLUMNAS.forEach((col) => {
        const v = original[mapa[col.id]];
        fila[col.id] = col.pct ? aPorcentaje(v) : String(v ?? '').trim();
      });
      return fila;
    })
    .filter((f) => f.contenido || f.tema)
    .map((f) => {
      temaAnterior = f.tema || temaAnterior;
      return { ...f, tema: temaAnterior };
    });
};

const TONOS = ['azul', 'rojo', 'verde', 'turquesa', 'violeta', 'naranja'];
const TONO_AREA = {
  pediatria: 'azul', emergentologia: 'rojo', emergento: 'rojo', habilidades: 'verde',
  'medicina familiar': 'turquesa', obstetricia: 'violeta', ginecologia: 'violeta',
  cirugia: 'verde', clinica: 'naranja'
};
const tonoDe = (tema) => {
  const t = normalizar(tema);
  return TONO_AREA[t] || TONOS[[...t].reduce((a, c) => a + c.charCodeAt(0), 0) % TONOS.length];
};

const claseInstrumento = (i) => {
  const t = normalizar(i);
  if (t.includes('oral')) return 'oral';
  if (t === 'oe') return 'oe';
  return 'base';
};

const unicos = (filas, id) => {
  const m = new Map();
  filas.forEach((f) => f[id] && !m.has(normalizar(f[id])) && m.set(normalizar(f[id]), f[id]));
  return [...m.values()].sort((a, b) => a.localeCompare(b, 'es-AR'));
};

export default function TablaEspecificaciones({ apiUrl, actualizado }) {
  const [filas, setFilas] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [area, setArea] = useState('');
  const [instrumentoFiltro, setInstrumentoFiltro] = useState('');
  const [pagina, setPagina] = useState(1);
  const [detalle, setDetalle] = useState(null);

  useEffect(() => {
    let vigente = true;
    setCargando(true);
    fetch(`${apiUrl}?vista=especificaciones`)
      .then((r) => r.json())
      .then((json) => {
        if (!vigente) return;
        if (json?.tipo !== 'especificaciones') {
          throw new Error(json?.error || 'El Apps Script todavía no responde la vista "especificaciones".');
        }
        setFilas(leerFilas(json.filas));
        setError('');
      })
      .catch((e) => vigente && setError(e.message))
      .finally(() => vigente && setCargando(false));
    return () => { vigente = false; };
  }, [apiUrl, actualizado]);

  const filtradas = useMemo(() => {
    const q = normalizar(busqueda);
    return filas.filter(
      (f) =>
        (!q || normalizar(`${f.tema} ${f.contenido}`).includes(q)) &&
        (!area || normalizar(f.tema) === normalizar(area)) &&
        (!instrumentoFiltro || normalizar(f.instrumento) === normalizar(instrumentoFiltro))
    );
  }, [filas, busqueda, area, instrumentoFiltro]);

  useEffect(() => setPagina(1), [busqueda, area, instrumentoFiltro]);

  const areas = useMemo(() => unicos(filas, 'tema'), [filas]);
  const instrumentos = useMemo(() => unicos(filas, 'instrumento'), [filas]);
  const paginas = Math.max(1, Math.ceil(filtradas.length / POR_PAGINA));
  const actual = Math.min(pagina, paginas);
  const visibles = filtradas.slice((actual - 1) * POR_PAGINA, actual * POR_PAGINA);

  const texto = (f, col) => (col.pct ? mostrarPct(f[col.id]) : f[col.id] || '—');

  const exportarCSV = () => {
    // Evita que Excel interprete como fórmula un texto de la hoja.
    const celda = (v) => `"${String(v).replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"`;
    const lineas = [
      COLUMNAS.map((c) => celda(c.titulo)),
      ...filtradas.map((f) => COLUMNAS.map((c) => celda(texto(f, c))))
    ].map((l) => l.join(';'));
    const url = URL.createObjectURL(
      new Blob(['\ufeff' + lineas.join('\r\n')], { type: 'text/csv;charset=utf-8' })
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Tabla_de_Especificaciones.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportarPDF = () => {
    const el = document.getElementById('contenedor-especificaciones-impresion');
    const horizontal = document.createElement('style');
    horizontal.textContent = '@page { size: A4 landscape; }';
    document.head.appendChild(horizontal);
    el.classList.add('modo-impresion');
    const limpiar = () => {
      el.classList.remove('modo-impresion');
      horizontal.remove();
      window.removeEventListener('afterprint', limpiar);
    };
    window.addEventListener('afterprint', limpiar);
    requestAnimationFrame(() => requestAnimationFrame(() => window.print()));
  };

  const exportar = (e) => {
    const tipo = e.target.value;
    e.target.value = '';
    if (tipo === 'csv') exportarCSV();
    if (tipo === 'pdf') exportarPDF();
  };

  if (cargando && !filas.length) {
    return <div className="te-aviso">Cargando la tabla de especificaciones…</div>;
  }
  if (error && !filas.length) {
    return <div className="te-aviso te-error" role="alert">No se pudo cargar la tabla. {error}</div>;
  }

  return (
    <div className="te">
      <div className="no-imprimir te-pantalla">
        <header className="te-titulo">
          <h2>Planificación de estaciones ECOE</h2>
          <p>Organización de escenarios, competencias e insumos</p>
        </header>

        {error && <div className="te-aviso te-error" role="alert">No se pudo actualizar. {error}</div>}

        <div className="te-kpis">
          <div><span>Estaciones</span><strong>{filas.length}</strong></div>
          <div><span>Áreas</span><strong>{areas.length}</strong></div>
          <div><span>Modalidades</span><strong>{instrumentos.length}</strong></div>
        </div>

        <div className="te-filtros">
          <input
            type="search"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar tema o contenido..."
            aria-label="Buscar tema o contenido"
          />
          <select value={area} onChange={(e) => setArea(e.target.value)} aria-label="Área">
            <option value="">Todas las áreas</option>
            {areas.map((a) => <option key={a}>{a}</option>)}
          </select>
          <select
            value={instrumentoFiltro}
            onChange={(e) => setInstrumentoFiltro(e.target.value)}
            aria-label="Instrumento"
          >
            <option value="">Todos los instrumentos</option>
            {instrumentos.map((m) => <option key={m}>{m}</option>)}
          </select>
          <select className="te-exportar" onChange={exportar} defaultValue="" aria-label="Exportar">
            <option value="" disabled>Exportar</option>
            <option value="csv">Excel (CSV)</option>
            <option value="pdf">PDF</option>
          </select>
        </div>

        <div className="te-scroll">
          <table className="te-tabla">
            <thead>
              <tr>
                {COLUMNAS.map((c) => <th key={c.id}>{c.titulo}</th>)}
                <th aria-label="Acciones"></th>
              </tr>
            </thead>
            <tbody>
              {visibles.map((f, i) => (
                <tr key={i}>
                  {COLUMNAS.map((c) => (
                    <td key={c.id} className={`te-col-${c.id}`}>
                      {c.pct ? (
                        <span className={`te-pct ${f[c.id] ? 'con-valor' : ''}`}>{mostrarPct(f[c.id])}</span>
                      ) : c.id === 'tema' ? (
                        <span className={`te-area te-${tonoDe(f.tema)}`}>{f.tema || '—'}</span>
                      ) : c.id === 'instrumento' && f.instrumento ? (
                        <span className={`te-instrumento ${claseInstrumento(f.instrumento)}`}>{f.instrumento}</span>
                      ) : (
                        <span className="te-texto">{f[c.id] || '—'}</span>
                      )}
                    </td>
                  ))}
                  <td>
                    <button type="button" className="te-ver" onClick={() => setDetalle(f)}>Ver detalle</button>
                  </td>
                </tr>
              ))}
              {!visibles.length && (
                <tr><td colSpan={COLUMNAS.length + 1} className="te-vacio">No hay estaciones con esos filtros.</td></tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="te-pie">
          <p>Deslice horizontalmente para ver todas las columnas en pantallas más pequeñas.</p>
          <nav aria-label="Páginas">
            <button type="button" disabled={actual === 1} onClick={() => setPagina(actual - 1)} aria-label="Página anterior">‹</button>
            {Array.from({ length: paginas }, (_, i) => i + 1).map((n) => (
              <button type="button" key={n} className={n === actual ? 'activa' : ''} onClick={() => setPagina(n)}>{n}</button>
            ))}
            <button type="button" disabled={actual === paginas} onClick={() => setPagina(actual + 1)} aria-label="Página siguiente">›</button>
          </nav>
        </div>
      </div>

      <div id="contenedor-especificaciones-impresion" className="te-impresion">
        <h2>Tabla de Especificaciones ECOE</h2>
        <table>
          <thead><tr>{COLUMNAS.map((c) => <th key={c.id}>{c.titulo}</th>)}</tr></thead>
          <tbody>
            {filtradas.map((f, i) => (
              <tr key={i}>{COLUMNAS.map((c) => <td key={c.id}>{texto(f, c)}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>

      {detalle && (
        <div className="te-fondo no-imprimir" onClick={() => setDetalle(null)}>
          <div
            className="te-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Detalle de la estación"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.key === 'Escape' && setDetalle(null)}
          >
            <h3>{detalle.contenido || detalle.tema}</h3>
            <dl>
              {Object.entries(detalle.original)
                .filter(([, v]) => String(v).trim())
                .map(([k, v]) => (
                  <React.Fragment key={k}><dt>{k}</dt><dd>{String(v)}</dd></React.Fragment>
                ))}
            </dl>
            <button type="button" className="te-ver" autoFocus onClick={() => setDetalle(null)}>Cerrar</button>
          </div>
        </div>
      )}
    </div>
  );
}