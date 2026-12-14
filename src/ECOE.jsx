import React, { useState, useEffect, useMemo } from 'react';
import './ECOE.css'; // Todos los estilos, colores e impresión viven acá
import TablaEspecificaciones from './TablaEspecificaciones';
import {
  ResponsiveContainer,
  RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, Radar,
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Cell,
  LineChart, Line
} from 'recharts';

const API_URL = "https://script.google.com/macros/s/AKfycby-qfURF_V4SjrHJIbr7_O-FVIm-QxUJf5nSwg3s5Lyx5as0o2jsEVQVfCSU751OprO-A/exec";
const STORAGE_HISTORIAL_EVALUADOR = 'ecoe_respuestas_evaluador_v1';

const UMBRAL_APROBACION_ESTACION = 60;
const PORCENTAJE_MIN_ESTACIONES_APROBADAS = 0.70;
const PROMEDIO_MIN_EXAMEN = 60;
const ESTACION_CRITICA_OBLIGATORIA = 'MONITORIZACIÓN CONTINUA Y PCR';
const ESCALA_ITEM_DEFAULT = 1;
const NOTA_MAXIMA_ITEM = 1;
const LIMITE_SEGUNDOS_ESTACION = 10 * 60; // 10 minutos

const MARCA = {
  navy: '#1c3f66',
  teal: '#5fa8ac'
};

const BANDAS = [
  { min: 90, bg: 'bg-emerald-700', text: 'text-white', nombre: 'Excelente' },
  { min: 80, bg: 'bg-emerald-500', text: 'text-white', nombre: 'Muy bueno' },
  { min: 70, bg: 'bg-teal-500', text: 'text-white', nombre: 'Bueno' },
  { min: 60, bg: 'bg-amber-400', text: 'text-slate-900', nombre: 'Aprobado justo' },
  { min: 0, bg: 'bg-rose-500', text: 'text-white', nombre: 'Desaprobado' }
];

const obtenerBanda = (porcentaje) => BANDAS.find((b) => porcentaje >= b.min) || BANDAS[BANDAS.length - 1];
const colorBarra = (porcentaje) => (porcentaje >= UMBRAL_APROBACION_ESTACION ? '#10b981' : '#f43f5e');

const obtenerNotaEscala = (porcentaje) => {
  const p = Math.round(porcentaje);
  if (p >= 96) return 10;
  if (p >= 90) return 9;
  if (p >= 83) return 8;
  if (p >= 77) return 7;
  if (p >= 70) return 6;
  if (p >= 65) return 5;
  if (p >= 60) return 4;
  return 2;
};

const formatearCronometro = (segundosTotales) => {
  const mins = Math.floor(segundosTotales / 60);
  const secs = segundosTotales % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

const normalizarTexto = (texto) => {
  if (!texto) return "";
  return texto
    .toString()
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
};

const esEstacionCritica = (nombreEstacion) =>
  normalizarTexto(nombreEstacion) === normalizarTexto(ESTACION_CRITICA_OBLIGATORIA);

// Orden de los días que vienen de la hoja (Lunes → Domingo; mañana antes que tarde).
// Soporta valores como "Miercoles", "Viernes mañana", "Sabado tarde", etc.
const ORDEN_DIAS = ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo'];
const ORDEN_TURNOS = ['manana', 'tarde', 'noche'];

const claveOrdenDia = (dia) => {
  const t = normalizarTexto(dia);
  const d = ORDEN_DIAS.findIndex((x) => t.includes(x));
  const tu = ORDEN_TURNOS.findIndex((x) => t.includes(x));
  return [d === -1 ? 99 : d, tu === -1 ? 0 : tu];
};

const compararDias = (a, b) => {
  const [da, ta] = claveOrdenDia(a);
  const [db, tb] = claveOrdenDia(b);
  if (da !== db) return da - db;
  if (ta !== tb) return ta - tb;
  return a.localeCompare(b, 'es-AR', { numeric: true });
};

// Número de estación: el que figure en el nombre ("Estación 3 ...") o,
// si no hay, su posición en la lista general.
const numeroEstacion = (nombre, lista) => {
  const m = normalizarTexto(nombre).match(/estacion\s*(?:n[°º]\s*)?(\d+)/);
  return m ? Number(m[1]) : lista.indexOf(nombre) + 1;
};

const normalizarNota = (valor, maxIndice = 2) => {
  if (typeof valor === 'boolean') return valor ? NOTA_MAXIMA_ITEM : 0;
  const num = parseFloat(valor);
  if (isNaN(num)) return 0;
  // maxIndice = 2 para ítems simples (comportamiento original);
  // para ítems multiopción se pasa opciones.length - 1.
  return Math.min(maxIndice, Math.max(0, num));
};

// ---------------------------------------------------------------
// ÍTEMS MULTIOPCIÓN POR COLOR
// Orden canónico de menor a mayor. El VERDE siempre es el puntaje
// total del ítem. El AZUL (opcional) va entre el amarillo y el verde.
// En la sheet: fila padre (ej. "3.2") + filas hijas ("3.2 a", "3.2 b"...)
// cuya descripción es el nombre del color y cuyo Puntaje_Max es el
// puntaje de esa opción.
// ---------------------------------------------------------------
const ORDEN_COLORES = ['rojo', 'amarillo', 'azul', 'verde'];

const ESTILOS_OPCION = {
  rojo: {
    nombre: 'ROJO',
    activo: 'bg-red-600 border-red-600 text-white shadow-sm',
    inactivo: 'bg-white border-slate-200 text-slate-600 hover:bg-red-50',
    texto: 'text-red-600'
  },
  amarillo: {
    nombre: 'AMARILLO',
    activo: 'bg-amber-500 border-amber-500 text-white shadow-sm',
    inactivo: 'bg-white border-slate-200 text-slate-600 hover:bg-amber-50',
    texto: 'text-amber-600'
  },
  azul: {
    nombre: 'AZUL',
    activo: 'bg-blue-600 border-blue-600 text-white shadow-sm',
    inactivo: 'bg-white border-slate-200 text-slate-600 hover:bg-blue-50',
    texto: 'text-blue-600'
  },
  verde: {
    nombre: 'VERDE',
    activo: 'bg-emerald-600 border-emerald-600 text-white shadow-sm',
    inactivo: 'bg-white border-slate-200 text-slate-600 hover:bg-emerald-50',
    texto: 'text-emerald-600'
  }
};

const detectarColorOpcion = (texto) => {
  const m = normalizarTexto(texto).match(/^(rojo|amarillo|azul|verde)\b/);
  return m ? m[1] : null;
};

// Ordena las opciones por color y fija el puntaje máximo del ítem = VERDE.
const finalizarItem = (it) => {
  if (!it.opciones || it.opciones.length === 0) return it;
  const opciones = [...it.opciones].sort(
    (a, b) => ORDEN_COLORES.indexOf(a.color) - ORDEN_COLORES.indexOf(b.color)
  );
  const verde = opciones.find((o) => o.color === 'verde');
  const total = verde ? verde.puntaje : Math.max(...opciones.map((o) => o.puntaje));
  if (it.puntajeMax && it.puntajeMax !== total) {
    console.warn(
      `Ítem ${it.codigo}: Puntaje_Max de la fila padre (${it.puntajeMax}) difiere del VERDE (${total}). Se usa el VERDE.`
    );
  }
  return { ...it, opciones, puntajeMax: total };
};

// Puntos otorgados por un ítem según la selección.
// - Ítem simple: 0 = no cumple, 1 = cumple (puntajeMax).
// - Ítem multiopción: la selección es el índice dentro de item.opciones.
const puntosDeItem = (item, seleccion) => {
  if (item.opciones && item.opciones.length > 0) {
    const op = item.opciones[seleccion];
    return op ? op.puntaje : 0;
  }
  return seleccion === 1 ? item.puntajeMax || 0 : 0;
};

// Muestra la descripción; si trae leyendas "ROJO= ... AMARILLO= ... AZUL= ... VERDE= ..."
// las separa en líneas con el color correspondiente.
function DescripcionItem({ descripcion }) {
  if (!descripcion) return null;

  const partes = descripcion.split(/\s*(ROJO|AMARILLO|AZUL|VERDE)\s*=\s*/i);
  if (partes.length < 3) return <span>{descripcion}</span>;

  const titulo = partes[0].trim();
  const leyendas = [];
  for (let i = 1; i < partes.length; i += 2) {
    leyendas.push({ clave: normalizarTexto(partes[i]), texto: (partes[i + 1] || '').trim() });
  }

  return (
    <div className="flex flex-col gap-1 mt-0.5">
      {titulo && <span className="font-semibold text-slate-800">{titulo}</span>}
      <div className="flex flex-col text-[11px] text-slate-600 pl-1 space-y-0.5">
        {leyendas.map((l) => (
          <div key={l.clave}>
            <strong className={ESTILOS_OPCION[l.clave]?.texto}>{ESTILOS_OPCION[l.clave]?.nombre}</strong> = {l.texto}
          </div>
        ))}
      </div>
    </div>
  );
}

const formatearFecha = (iso) => {
  if (!iso) return 'Sin fecha';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return 'Sin fecha';
  return d.toLocaleDateString('es-AR', { day: '2-digit', month: 'short', year: 'numeric' });
};

const MembretePDF = () => (
  <div className="membrete-impresion">
    <div className="flex items-center gap-4">
      <img
        src="/Membrete-UNVMHumanas.png"
        alt="Membrete UNVM Humanas"
        className="ecoe-membrete-logo"
      />
    </div>
    <div className="text-right">
      <h1 className="text-sm font-bold tracking-widest text-slate-800 uppercase" style={{ fontFamily: 'Georgia, serif' }}>
        Medicina
      </h1>
      <p className="text-[10px] text-slate-500 uppercase tracking-wider">
        Universidad Nacional de Villa María
      </p>
    </div>
  </div>
);

function EncabezadoECOE({ vista, setVista, totalEstudiantes, totalEstaciones, esAdmin }) {
  // El evaluador (no admin) solo ve el mapa de evaluaciones
  const tabs = [
    { id: 'mapa', label: esAdmin ? 'Mapa de calor' : 'Estudiantes a evaluar' },
    ...(esAdmin
      ? [
          { id: 'analisis', label: 'Análisis de resultados' },
          { id: 'portafolio', label: 'Portafolio de estudiante' },
          { id: 'especificaciones', label: 'Tabla de Especificaciones' }
        ]
      : [])
  ];

  return (
    <div className="ecoe-header-gradient rounded-2xl overflow-hidden shadow-sm border border-slate-200 no-imprimir">
      <div className="px-6 pt-6 pb-5 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-black text-white tracking-tight" style={{ fontFamily: 'Georgia, serif' }}>
              ECOE
            </span>
            <span className="text-xs font-semibold text-slate-200 uppercase tracking-wide">
              Evaluación Clínica Objetiva Estructurada
            </span>
          </div>
          <p className="text-[11px] text-slate-300 mt-1">
            {totalEstudiantes} estudiantes · {totalEstaciones} estaciones activas
          </p>
        </div>
      </div>

      <div className="bg-black/15 px-4">
        <div className="flex gap-1">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setVista(t.id)}
              className={`px-4 py-3 text-xs font-bold uppercase tracking-wide transition-colors border-b-2 ${
                vista === t.id
                  ? 'text-white border-white'
                  : 'text-slate-300 border-transparent hover:text-white hover:border-white/40'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function TarjetaMetrica({ etiqueta, valor, detalle, acento }) {
  return (
    <div className="bg-white rounded-xl p-4 border border-slate-200">
      <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">{etiqueta}</p>
      <p className={`text-2xl font-black mt-1 ${acento || 'text-slate-800'}`}>{valor}</p>
      {detalle && <p className="text-[11px] text-slate-400 mt-0.5">{detalle}</p>}
    </div>
  );
}

function VistaAnalisisResultados({ datosPorEstacion, resultadosMap, dniFiltro, listaEstudiantes, diaFiltro }) {
  const datosCalculados = useMemo(() => {
    let estudiantesFiltrados = listaEstudiantes;

    if (dniFiltro) {
      estudiantesFiltrados = listaEstudiantes.filter((e) => e.dni === dniFiltro);
    }

    if (diaFiltro) {
      estudiantesFiltrados = estudiantesFiltrados.filter(
        (e) => normalizarTexto(e.dia) === normalizarTexto(diaFiltro)
      );
    }

    if (!dniFiltro && !diaFiltro) {
      return datosPorEstacion;
    }

    const estacionesActivas = new Set(
      estudiantesFiltrados.flatMap((e) => e.estaciones || [])
    );

    if (estudiantesFiltrados.length === 0) {
      return [];
    }

    const datosFiltrados = datosPorEstacion.filter((d) =>
      estacionesActivas.has(d.estacion)
    );

    if (dniFiltro) {
      return datosFiltrados.map((d) => {
        const res = resultadosMap[`${dniFiltro}__${d.estacion}`];

        return {
          estacion: d.estacion,
          promedio: res ? res.porcentaje : 0,
          evaluados: res ? 1 : 0,
          estado: res ? res.estado : 'Sin datos',
          nota: res ? res.notaEscala : '—'
        };
      });
    }

    const dnisDelDia = new Set(estudiantesFiltrados.map((e) => e.dni));

    return datosFiltrados.map((d) => {
      const resultadosDelDia = Object.values(resultadosMap).filter(
        (r) => r.estacion === d.estacion && dnisDelDia.has(r.dni)
      );

      const promedio =
        resultadosDelDia.length > 0
          ? Math.round(
              resultadosDelDia.reduce((acc, r) => acc + r.porcentaje, 0) /
                resultadosDelDia.length
            )
          : 0;

      const aprobados = resultadosDelDia.filter(
        (r) => r.porcentaje >= UMBRAL_APROBACION_ESTACION
      ).length;

      return {
        estacion: d.estacion,
        promedio,
        evaluados: resultadosDelDia.length,
        estado:
          resultadosDelDia.length > 0
            ? aprobados === resultadosDelDia.length
              ? 'Aprobado'
              : 'Desaprobado'
            : 'Sin datos',
        nota:
          resultadosDelDia.length > 0
            ? obtenerNotaEscala(promedio)
            : '—'
      };
    });
  }, [
    datosPorEstacion,
    dniFiltro,
    diaFiltro,
    resultadosMap,
    listaEstudiantes
  ]);

  const hayDatos = datosCalculados.some((d) => d.evaluados > 0);

  const promedioGeneral = useMemo(() => {
    const conDatos = datosCalculados.filter((d) => d.evaluados > 0);
    if (conDatos.length === 0) return 0;
    return Math.round(conDatos.reduce((acc, d) => acc + d.promedio, 0) / conDatos.length);
  }, [datosCalculados]);

  const estacionMasDificil = useMemo(() => {
    const conDatos = datosCalculados.filter((d) => d.evaluados > 0);
    if (conDatos.length === 0) return null;
    return conDatos.reduce((min, d) => (d.promedio < min.promedio ? d : min), conDatos[0]);
  }, [datosCalculados]);

  const estacionMasFacil = useMemo(() => {
    const conDatos = datosCalculados.filter((d) => d.evaluados > 0);
    if (conDatos.length === 0) return null;
    return conDatos.reduce((max, d) => (d.promedio > max.promedio ? d : max), conDatos[0]);
  }, [datosCalculados]);

  const tasaAprobacion = useMemo(() => {
    const estacionesActivas = new Set(
      datosCalculados.filter((d) => d.evaluados > 0).map((d) => d.estacion)
    );
    if (estacionesActivas.size === 0) return 0;

    const dnisPermitidos = new Set(
      listaEstudiantes
        .filter((e) => !dniFiltro || e.dni === dniFiltro)
        .filter((e) => !diaFiltro || normalizarTexto(e.dia) === normalizarTexto(diaFiltro))
        .map((e) => e.dni)
    );

    const evaluacionesFiltradas = Object.values(resultadosMap).filter(
      (r) => estacionesActivas.has(r.estacion) && dnisPermitidos.has(r.dni)
    );

    if (evaluacionesFiltradas.length === 0) return 0;

    const aprobadas = evaluacionesFiltradas.filter(
      (r) => r.porcentaje >= UMBRAL_APROBACION_ESTACION
    ).length;

    return Math.round((aprobadas / evaluacionesFiltradas.length) * 100);
  }, [datosCalculados, resultadosMap, listaEstudiantes, dniFiltro, diaFiltro]);

  if (!hayDatos) {
    return (
      <div className="bg-white rounded-xl p-12 text-center border border-slate-200">
        <p className="text-xs font-semibold text-slate-500">
          Todavía no hay evaluaciones cargadas para este estudiante / filtro.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <TarjetaMetrica etiqueta="Rendimiento promedio" valor={`${promedioGeneral}%`} />
        <TarjetaMetrica
          etiqueta="Tasa de estaciones aprobadas"
          valor={`${tasaAprobacion}%`}
          acento={tasaAprobacion >= 70 ? 'text-emerald-600' : 'text-rose-600'}
        />
        <TarjetaMetrica
          etiqueta="Estación más difícil"
          valor={estacionMasDificil ? `${estacionMasDificil.promedio}%` : '—'}
          detalle={estacionMasDificil?.estacion}
          acento="text-rose-600"
        />
        <TarjetaMetrica
          etiqueta="Estación más fácil"
          valor={estacionMasFacil ? `${estacionMasFacil.promedio}%` : '—'}
          detalle={estacionMasFacil?.estacion}
          acento="text-emerald-600"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl p-5 border border-slate-200">
          <h3 className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-3">
            Rendimiento por estación (%)
          </h3>
          <ResponsiveContainer width="100%" height={300}>
            <RadarChart data={datosCalculados} outerRadius="75%">
              <PolarGrid stroke="#e2e8f0" />
              <PolarAngleAxis dataKey="estacion" tick={{ fontSize: 10, fill: '#475569' }} />
              <PolarRadiusAxis angle={30} domain={[0, 100]} tick={{ fontSize: 9, fill: '#94a3b8' }} />
              <Radar
                name="Promedio"
                dataKey="promedio"
                stroke={MARCA.navy}
                fill={MARCA.teal}
                fillOpacity={0.5}
              />
              <Tooltip formatter={(v) => `${v}%`} />
            </RadarChart>
          </ResponsiveContainer>
        </div>

        <div className="bg-white rounded-xl p-5 border border-slate-200">
          <h3 className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-3">
            Comparativa de puntuaciones por estación
          </h3>
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={datosCalculados} margin={{ top: 8, right: 8, left: -20, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="estacion" tick={{ fontSize: 9, fill: '#475569' }} interval={0} angle={-20} textAnchor="end" height={60} />
              <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: '#94a3b8' }} />
              <Tooltip formatter={(v) => `${v}%`} />
              <Bar dataKey="promedio" radius={[6, 6, 0, 0]}>
                {datosCalculados.map((d, i) => (
                  <Cell key={i} fill={colorBarra(d.promedio)} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-3 py-1.5 border-b border-slate-100">
          <h3 className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">
            Resumen por estación
          </h3>
        </div>

        <table className="w-full text-left text-[9px]">
          <thead>
            <tr className="bg-slate-50 text-[8px] font-bold text-slate-500 uppercase tracking-wider">
              <th className="px-1 py-1">Estación</th>
              <th className="px-1 py-1 text-center">Eval.</th>
              <th className="px-1 py-1 text-center">Prom / Nota</th>
              <th className="px-1 py-1 text-center">Estado</th>
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100">
            {datosCalculados.map((d, i) => {
              const banda = obtenerBanda(d.promedio);

              return (
                <tr key={i} className="hover:bg-slate-50/50">
                  <td className="px-1 py-1 font-semibold text-slate-700 leading-tight">
                    {d.estacion}
                    {esEstacionCritica(d.estacion) && (
                      <span className="ml-1 inline-block text-[7px] font-bold uppercase px-1 py-0.2 rounded bg-rose-100 text-rose-700">
                        Crítica
                      </span>
                    )}
                  </td>

                  <td className="px-1 py-1 text-center text-slate-500">
                    {d.evaluados}
                  </td>

                  <td className="px-1 py-1 text-center font-bold text-slate-700">
                    {d.evaluados > 0 ? (
                      <span className="inline-flex items-center gap-1 bg-slate-100 px-1 py-0.5 rounded text-[8px]">
                        <span>{d.promedio}%</span>
                        <span className="text-slate-400 font-normal">|</span>
                        <span>N: {d.nota ?? '—'}</span>
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>

                  <td className="px-1 py-1 text-center">
                    {d.evaluados > 0 ? (
                      <span
                        className={`inline-block text-[8px] font-bold px-1 py-0.5 rounded ${banda.bg} ${banda.text}`}
                      >
                        {banda.nombre}
                      </span>
                    ) : (
                      <span className="text-[8px] text-slate-300">
                        Sin datos
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function VistaPortafolio({ listaEstudiantes, resultadosMap, pfoMap, calcularResumenEstudiante, dniSeleccionado, setDniSeleccionado }) {
  const estudiante = listaEstudiantes.find((e) => e.dni === dniSeleccionado) || null;
  const historialPfoEstudiante = estudiante ? (pfoMap[estudiante.dni] || []) : [];

  const lineaDeTiempo = useMemo(() => {
    if (!estudiante) return [];
    return estudiante.estaciones
      .map((estacion) => resultadosMap[`${estudiante.dni}__${estacion}`])
      .filter(Boolean)
      .sort((a, b) => new Date(a.timestamp || 0) - new Date(b.timestamp || 0));
  }, [estudiante, resultadosMap]);

  const datosEvolucion = useMemo(
    () => lineaDeTiempo.map((r, i) => ({ nombre: r.estacion, orden: i + 1, porcentaje: r.porcentaje })),
    [lineaDeTiempo]
  );

  const resumen = estudiante ? calcularResumenEstudiante(estudiante) : null;

  const modulosConEstado = useMemo(() => {
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);

    return historialPfoEstudiante.map((m) => {
      const inicio = m.desde ? new Date(m.desde) : null;
      const fin = m.hasta ? new Date(m.hasta) : null;
      let estado = 'Completado';

      if (inicio && !isNaN(inicio) && hoy < inicio) {
        estado = 'Pendiente';
      } else if (inicio && fin && !isNaN(inicio) && !isNaN(fin) && hoy >= inicio && hoy <= fin) {
        estado = 'En Curso';
      } else if (fin && !isNaN(fin) && hoy > fin) {
        estado = 'Completado';
      }

      const fIni = inicio && !isNaN(inicio) ? inicio.toLocaleDateString('es-AR') : '';
      const fFin = fin && !isNaN(fin) ? fin.toLocaleDateString('es-AR') : '';
      const periodoTexto = [m.rango, fIni && fFin ? `(${fIni} al ${fFin})` : ''].filter(Boolean).join(' ');

      return { ...m, estado, periodoTexto };
    });
  }, [historialPfoEstudiante]);

  const cohorteReal = useMemo(() => {
    const primera = historialPfoEstudiante.find((m) => m.desde);
    if (!primera) return estudiante?.cohorte || 'Sin cohorte';
    const fecha = new Date(primera.desde);
    if (isNaN(fecha)) return estudiante?.cohorte || 'Sin cohorte';
    const mes = fecha.toLocaleDateString('es-AR', { month: 'long' });
    const anio = fecha.getFullYear();
    return `${mes.charAt(0).toUpperCase() + mes.slice(1)} de ${anio}`;
  }, [historialPfoEstudiante, estudiante]);

  const localidadReal = historialPfoEstudiante[0]?.localidad || estudiante?.localidad || 'Villa María';

  const avancePfo = useMemo(() => {
    if (modulosConEstado.length === 0) {
      return { etapa: 'Sin rotaciones registradas', institucion: '—' };
    }
    const enCurso = modulosConEstado.find((m) => m.estado === 'En Curso');
    if (enCurso) {
      return {
        etapa: enCurso.rotacion,
        institucion: enCurso.hospital || `Sin institución asignada (${enCurso.rotacion})`
      };
    }
    const pendientes = modulosConEstado.filter((m) => m.estado === 'Pendiente');
    if (pendientes.length === 0) {
      const ultimo = modulosConEstado[modulosConEstado.length - 1];
      return {
        etapa: 'Trayecto PFO Completado',
        institucion: ultimo.hospital || 'Todas las rotaciones finalizadas'
      };
    }
    return {
      etapa: pendientes[0].rotacion,
      institucion: pendientes[0].hospital || `Sin institución asignada (${pendientes[0].rotacion})`
    };
  }, [modulosConEstado]);

  const descargarPortafolioPDF = () => {
    const tituloOriginal = document.title;
    if (estudiante) {
      document.title = `Portafolio_${estudiante.alumno.replace(/\s+/g, '_')}_${estudiante.dni}`;
    }
    const el = document.getElementById('contenedor-portafolio-impresion');
    if (el) el.classList.add('modo-impresion');

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        window.print();
        setTimeout(() => {
          if (el) el.classList.remove('modo-impresion');
          document.title = tituloOriginal;
        }, 100);
      });
    });
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl p-5 border border-slate-200 no-imprimir flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-2">
            Seleccionar estudiante
          </label>
          <select
            value={dniSeleccionado || ''}
            onChange={(e) => setDniSeleccionado(e.target.value)}
            className="w-full sm:w-96 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          >
            <option value="">— Elegí un estudiante —</option>
            {listaEstudiantes.map((e) => (
              <option key={e.dni} value={e.dni}>
                {e.alumno} (DNI: {e.dni})
              </option>
            ))}
          </select>
        </div>

        {estudiante && (
          <button
            onClick={descargarPortafolioPDF}
            className="bg-slate-800 hover:bg-slate-900 text-white font-bold px-4 py-2.5 rounded-xl text-xs transition-colors flex items-center gap-2 shadow-sm self-end sm:self-auto no-imprimir"
          >
            📊 Descargar Portafolio Completo en PDF
          </button>
        )}
      </div>

      {!estudiante ? (
        <div className="bg-white rounded-xl p-12 text-center border border-slate-200">
          <p className="text-xs font-semibold text-slate-500">Elegí un estudiante para ver su portafolio.</p>
        </div>
      ) : (
        <div id="contenedor-portafolio-impresion" className="space-y-6 p-1">
          <MembretePDF />

          <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-black text-slate-900">{estudiante.alumno}</h2>
                <span className="bg-blue-50 text-blue-700 text-[10px] font-bold px-2.5 py-0.5 rounded-full border border-blue-200">
                  Cohorte {cohorteReal}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                DNI: <span className="font-semibold text-slate-700">{estudiante.dni}</span> · Localidad: <span className="font-semibold text-slate-700">{localidadReal}</span>
              </p>
            </div>

            <div className="bg-slate-50 px-4 py-2.5 rounded-xl border border-slate-100 text-right w-full md:w-auto">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Trayecto PFO</p>
              <p className="text-xs font-bold text-slate-800 mt-0.5">Etapa Actual: {avancePfo.etapa}</p>
              <p className="text-[10px] text-slate-500">Inst: {avancePfo.institucion}</p>
            </div>
          </div>

          <div className="hidden modo-impresion mb-4 pb-3 border-b border-slate-300">
            <h2 className="text-xl font-bold text-slate-900">Portafolio ECOE - {estudiante.alumno}</h2>
            <p className="text-xs text-slate-600">DNI: {estudiante.dni} · Localidad: {localidadReal} · Cohorte: {cohorteReal}</p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <TarjetaMetrica etiqueta="Promedio histórico" valor={`${resumen.promedio}%`} />
            <TarjetaMetrica etiqueta="Estaciones evaluadas" valor={`${resumen.evaluadas}/${resumen.totalAsignadas}`} />
            <TarjetaMetrica etiqueta="Estaciones aprobadas" valor={resumen.aprobadas} detalle={`mínimo ${resumen.minAprobar}`} acento="text-emerald-600" />
            <TarjetaMetrica
              etiqueta="Resultado ECOE"
              valor={resumen.resultadoFinal}
              detalle={resumen.criticaDesaprobada ? `${ESTACION_CRITICA_OBLIGATORIA} < ${UMBRAL_APROBACION_ESTACION}%` : undefined}
              acento={
                resumen.resultadoFinal === 'Aprobado'
                  ? 'text-emerald-600'
                  : resumen.resultadoFinal === 'Desaprobado'
                  ? 'text-rose-600'
                  : 'text-slate-500'
              }
            />
          </div>

          <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm">
            <h3 className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-4">
              Trayecto PFO - Cronograma de Módulos
            </h3>

            {modulosConEstado.length === 0 ? (
              <p className="text-xs text-slate-400 italic">
                No se encontraron rotaciones registradas en Rotaciones_PFO para este estudiante.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {modulosConEstado.map((mod, idx) => {
                  const esCurso = mod.estado === 'En Curso';
                  const esCompletado = mod.estado === 'Completado';
                  return (
                    <div
                      key={idx}
                      className={`p-3 rounded-lg border flex flex-col justify-between ${
                        esCurso
                          ? 'border-blue-200 bg-blue-50/30 shadow-xs'
                          : 'border-slate-100 bg-slate-50/50'
                      }`}
                    >
                      <div>
                        <div className="flex justify-between items-center gap-2">
                          <span className={`text-xs font-bold ${esCurso ? 'text-blue-900 font-extrabold' : 'text-slate-800'}`}>
                            {mod.rotacion}
                          </span>
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                              esCompletado
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : esCurso
                                ? 'bg-blue-100 text-blue-800 border-blue-200'
                                : 'bg-slate-200 text-slate-700 border-slate-200'
                            }`}
                          >
                            {mod.estado}
                          </span>
                        </div>
                        {mod.periodoTexto && (
                          <p className={`text-[11px] mt-1 ${esCurso ? 'text-blue-700' : 'text-slate-500'}`}>
                            {mod.periodoTexto}
                          </p>
                        )}
                      </div>
                      <p className={`text-[11px] font-medium mt-2 pt-2 border-t ${esCurso ? 'text-blue-900 border-blue-100 font-semibold' : 'text-slate-700 border-slate-200/60'}`}>
                        {mod.hospital || `Sin institución asignada (${mod.rotacion})`}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="bg-white rounded-xl p-5 border border-slate-200">
            <h3 className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-3">Evolución de rendimiento (%)</h3>
            {datosEvolucion.length === 0 ? (
              <p className="text-xs text-slate-400 italic">Este estudiante todavía no tiene estaciones evaluadas.</p>
            ) : (
              <ResponsiveContainer width="100%" height={260}>
                <LineChart data={datosEvolucion} margin={{ top: 8, right: 16, left: -20, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="nombre" tick={{ fontSize: 9, fill: '#475569' }} interval={0} angle={-20} textAnchor="end" height={60} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: '#94a3b8' }} />
                  <Tooltip formatter={(v) => `${v}%`} />
                  <Line type="monotone" dataKey="porcentaje" stroke={MARCA.navy} strokeWidth={2} dot={{ r: 4, fill: MARCA.teal }} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function ECOE({ user }) {
  const { esAdmin, userEstacion, nombreUsuario } = useMemo(() => {
    let u = user;
    if (!u) {
      try {
        const raw = localStorage.getItem('user') || sessionStorage.getItem('user');
        u = raw ? JSON.parse(raw) : null;
      } catch {
        u = null;
      }
    }
    const rol = normalizarTexto(u?.rol || u?.role || u?.Rol || '');
    const admin = rol === 'admin' || rol === 'administrador' || u?.isAdmin === true;
    return {
      esAdmin: admin,
      userEstacion: admin ? '' : (u?.estacion || u?.Estacion || ''),
      nombreUsuario: u?.nombre || u?.name || u?.Nombre || ''
    };
  }, [user]);

  const puedeVerEstacion = (estacion) =>
    esAdmin || (userEstacion && normalizarTexto(estacion) === normalizarTexto(userEstacion));

  const [vista, setVista] = useState('mapa');
  const [pfoDatos, setPfoDatos] = useState([]);

  const [ecoeDatos, setEcoeDatos] = useState([]);
  const [estacionesConfigRaw, setEstacionesConfigRaw] = useState([]);
  const [asignacionesRaw, setAsignacionesRaw] = useState([]);
  const [loadingEcoe, setLoadingEcoe] = useState(true);
  const [errorCarga, setErrorCarga] = useState(null);
  const [ultimaActualizacion, setUltimaActualizacion] = useState(null);

  const [searchEcoe, setSearchEcoe] = useState('');
  const [filtroEstacionEcoe, setFiltroEstacionEcoe] = useState('todas');
  const [filtroDiaEcoe, setFiltroDiaEcoe] = useState('todos');

  const [estudianteSeleccionado, setEstudianteSeleccionado] = useState(null);
  const [estacionSeleccionada, setEstacionSeleccionada] = useState(null);
  const [evaluadorActual, setEvaluadorActual] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [estadoGuardado, setEstadoGuardado] = useState(null);
  const [segundosTranscurridos, setSegundosTranscurridos] = useState(0);

  const [dniPortafolio, setDniPortafolio] = useState('');
  const [dniFiltroAnalisis, setDniFiltroAnalisis] = useState('');
  const [diaFiltroAnalisis, setDiaFiltroAnalisis] = useState('');

  const [historialLocalEvaluador, setHistorialLocalEvaluador] = useState(() => {
    try {
      const guardado = localStorage.getItem(STORAGE_HISTORIAL_EVALUADOR);
      return guardado ? JSON.parse(guardado) : {};
    } catch {
      return {};
    }
  });

  const [colaPendientes, setColaPendientes] = useState(() => {
    try {
      const guardado = localStorage.getItem('ecoe_cola_offline');
      return guardado ? JSON.parse(guardado) : [];
    } catch {
      return [];
    }
  });
  const [sincronizando, setSincronizando] = useState(false);
  const [onlineStatus, setOnlineStatus] = useState(navigator.onLine);

  // Minutero de evaluación: inicia al abrir un estudiante y se reinicia si cambia de alumno o estación
  useEffect(() => {
    if (!estudianteSeleccionado) {
      setSegundosTranscurridos(0);
      return;
    }

    setSegundosTranscurridos(0);
    const inicio = Date.now();
    const intervalo = setInterval(() => {
      setSegundosTranscurridos(Math.floor((Date.now() - inicio) / 1000));
    }, 1000);

    return () => clearInterval(intervalo);
  }, [estudianteSeleccionado?.dni, estacionSeleccionada]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_HISTORIAL_EVALUADOR, JSON.stringify(historialLocalEvaluador));
    } catch (e) {
      console.error("Error guardando historial de respuestas en localStorage:", e);
    }
  }, [historialLocalEvaluador]);

  useEffect(() => {
    const handleOnline = () => setOnlineStatus(true);
    const handleOffline = () => setOnlineStatus(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('ecoe_cola_offline', JSON.stringify(colaPendientes));
    } catch (e) {
      console.error("Error guardando en localStorage:", e);
    }
  }, [colaPendientes]);

  useEffect(() => {
    if (onlineStatus && colaPendientes.length > 0 && !sincronizando) {
      sincronizarCola();
    }
  }, [onlineStatus, colaPendientes]);

  const sincronizarCola = async () => {
    if (colaPendientes.length === 0 || sincronizando) return;
    setSincronizando(true);

    const pendientesActuales = [...colaPendientes];
    const noSincronizados = [];

    for (const item of pendientesActuales) {
      try {
        await fetch(API_URL, {
          method: 'POST',
          mode: 'no-cors',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(item)
        });
      } catch (err) {
        console.error("Fallo al sincronizar ítem:", err);
        noSincronizados.push(item);
      }
    }

    setColaPendientes(noSincronizados);
    setSincronizando(false);
    cargarDatos();
  };

  const cargarResultados = async () => {
    const pedir = (v) => fetch(`${API_URL}?vista=${v}`).then((r) => r.json());
    if (esAdmin) return pedir('ecoe');

    const estado = await pedir('ecoe_estado').catch(() => null);
    const filas = estado?.tipo === 'ecoe_estado' ? estado.filas : await pedir('ecoe');
    return (Array.isArray(filas) ? filas : []).map((f) => ({
      DNI_Estudiante: f.DNI_Estudiante || f.dni,
      Estacion: f.Estacion || f.estacion,
      Evaluador: f.Evaluador || f.evaluador || '',
      Detalle_Items: f.Detalle_Items || f.detalleItems || '',
      Observaciones: f.Observaciones || f.observaciones || '',
      Timestamp: f.Timestamp || f.timestamp || ''
    }));
  };

  const cargarDatos = async () => {
    setLoadingEcoe(true);
    try {
      const [resultados, config, asignaciones, pfo] = await Promise.all([
        cargarResultados(),
        fetch(`${API_URL}?vista=estaciones`).then((r) => r.json()),
        fetch(`${API_URL}?vista=asignaciones`).then((r) => r.json()),
        fetch(`${API_URL}?vista=pfo`).then((r) => r.json()).catch(() => [])
      ]);

      setEcoeDatos(Array.isArray(resultados) ? resultados : []);
      setEstacionesConfigRaw(Array.isArray(config) ? config : []);
      setAsignacionesRaw(Array.isArray(asignaciones) ? asignaciones : []);
      setPfoDatos(Array.isArray(pfo) ? pfo : []);
      setErrorCarga(null);
      setUltimaActualizacion(new Date());

    } catch (err) {
      console.error("Error cargando datos", err);
      setErrorCarga('No se pudieron cargar los datos de ECOE. Revisá la conexión e intentá actualizar la vista.');
    } finally {
      setLoadingEcoe(false);
    }
  };

  useEffect(() => {
    cargarDatos();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [esAdmin]);

  const estacionesConfigMap = useMemo(() => {
    const map = {};

    let ultimaEstacion = '';
    let ultimaCategoria = '';
    let ultimoOrdenCategoria = 0;

    estacionesConfigRaw.forEach((item) => {
      const codigo = (item.Item_Codigo || item.item_codigo || '').toString().trim();
      const descripcion = (item.Item_Descripcion || item.item_descripcion || '').toString();
      const puntajeMaxItem = parseFloat(item.Puntaje_Max || item.puntaje_max || 0) || 0;

      const matchCodigoOpcion = codigo.match(/^(.+?)\s*([a-zA-Z])$/);
      const colorOpcion = matchCodigoOpcion ? detectarColorOpcion(descripcion) : null;
      const esOpcion = !!colorOpcion;

      let estacion = item.Estacion || item.estacion || '';
      let catNombre = item.Categoria || item.categoria || '';
      let ordenCategoria = parseFloat(item.Orden_Categoria || item.orden_categoria || 0) || 0;

      if (esOpcion) {
        if (!estacion) estacion = ultimaEstacion;
        if (!catNombre && estacion === ultimaEstacion) catNombre = ultimaCategoria;
        if (!ordenCategoria && estacion === ultimaEstacion) ordenCategoria = ultimoOrdenCategoria;
      }

      if (!estacion) return;
      catNombre = catNombre || 'General';

      ultimaEstacion = estacion;
      ultimaCategoria = catNombre;
      ultimoOrdenCategoria = ordenCategoria;

      const codigoBase = esOpcion ? matchCodigoOpcion[1].trim() : codigo;

      if (!map[estacion]) {
        map[estacion] = { nombre: estacion, categorias: {} };
      }

      if (!map[estacion].categorias[catNombre]) {
        map[estacion].categorias[catNombre] = {
          nombre: catNombre,
          itemsMap: {},
          orden: ordenCategoria
        };
      }

      const categoriaActual = map[estacion].categorias[catNombre];
      const claveUnica = codigoBase || descripcion;

      if (!categoriaActual.itemsMap[claveUnica]) {
        categoriaActual.itemsMap[claveUnica] = {
          codigo: codigoBase,
          descripcion: '',
          puntajeMax: 0,
          opciones: [],
          orden: 0
        };
      }

      const it = categoriaActual.itemsMap[claveUnica];
      if (!it.orden) it.orden = parseFloat(item.Orden_Item || item.orden_item || 0) || 0;

      if (esOpcion) {
        it.opciones.push({ color: colorOpcion, puntaje: puntajeMaxItem });
      } else {
        it.descripcion = descripcion;
        it.puntajeMax = puntajeMaxItem;
      }
    });

    Object.values(map).forEach((est) => {
      let puntajeTotalEstacion = 0;

      est.categorias = Object.values(est.categorias).map((cat) => {
        let puntajeMaxCat = 0;
        const itemsArray = Object.values(cat.itemsMap)
          .map(finalizarItem)
          .sort((a, b) => a.orden - b.orden);

        itemsArray.forEach((it) => {
          puntajeMaxCat += it.puntajeMax;
        });

        puntajeTotalEstacion += puntajeMaxCat;
        delete cat.itemsMap;

        return {
          ...cat,
          items: itemsArray,
          puntajeMaxCategoria: puntajeMaxCat
        };
      }).sort((a, b) => a.orden - b.orden);

      est.puntajeMax = puntajeTotalEstacion;
    });

    return map;
  }, [estacionesConfigRaw]);

  const estudiantesMap = useMemo(() => {
    const map = {};
    asignacionesRaw.forEach((a) => {
      const dni = (a.DNI_Estudiante || a.dni || '').toString();
      const alumno = a.Nombre_Estudiante || a.alumno || 'Sin Nombre';
      const dia = a.Dia || a.dia || '';
      const estacion = a.Estacion || a.estacion;

      const cohorte = a.Cohorte || a.cohorte || '...';
      const localidad = a.Localidad || a.localidad || 'Villa María';

      if (!dni || !estacion) return;

      if (!map[dni]) {
        map[dni] = {
          dni,
          alumno,
          dia,
          cohorte,
          localidad,
          estaciones: []
        };
      }
      if (!map[dni].estaciones.includes(estacion)) {
        map[dni].estaciones.push(estacion);
      }
    });
    return map;
  }, [asignacionesRaw]);

  const listaEstudiantes = useMemo(
    () => Object.values(estudiantesMap).sort((a, b) => a.alumno.localeCompare(b.alumno)),
    [estudiantesMap]
  );

  const listaDiasAnalisis = useMemo(() => {
    const dias = new Map();

    listaEstudiantes.forEach((est) => {
      const diaOriginal = (est.dia || '').toString().trim();
      if (!diaOriginal) return;

      const clave = normalizarTexto(diaOriginal);
      if (!dias.has(clave)) dias.set(clave, diaOriginal);
    });

    return Array.from(dias.values()).sort(compararDias);
  }, [listaEstudiantes]);

  const listaDiasMapa = useMemo(() => {
    const dias = new Map();
    listaEstudiantes.forEach((est) => {
      if (!esAdmin && !est.estaciones.some((e) => puedeVerEstacion(e))) return;
      const diaOriginal = (est.dia || '').toString().trim();
      if (!diaOriginal) return;
      const clave = normalizarTexto(diaOriginal);
      if (!dias.has(clave)) dias.set(clave, diaOriginal);
    });
    return Array.from(dias.values()).sort(compararDias);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listaEstudiantes, esAdmin, userEstacion]);

  useEffect(() => {
    if (filtroDiaEcoe === 'todos') return;
    const existe = listaDiasMapa.some(
      (d) => normalizarTexto(d) === normalizarTexto(filtroDiaEcoe)
    );
    if (!existe) setFiltroDiaEcoe('todos');
  }, [listaDiasMapa, filtroDiaEcoe]);

  const listaEstacionesTotales = useMemo(() => {
    const set = new Set();
    asignacionesRaw.forEach((a) => {
      const estacion = a.Estacion || a.estacion;
      if (estacion) set.add(estacion);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es-AR', { numeric: true }));
  }, [asignacionesRaw]);

  const resultadosMap = useMemo(() => {
    const map = {};
    ecoeDatos.forEach((item) => {
      const dni = (item.DNI_Estudiante || item.dni || '').toString();
      const estacion = item.Estacion || item.estacion;
      if (!dni || !estacion) return;

      const puntaje = parseFloat(item.Puntaje_Total || item.puntaje || 0) || 0;
      const puntajeMax = parseFloat(item.Puntaje_Max_Estacion || item.puntajeMax || 100) || 100;
      const porcentaje = puntajeMax > 0 ? Math.round((puntaje / puntajeMax) * 100) : 0;
      const notaEscala = obtenerNotaEscala(porcentaje);

      let detalle = {};
      try {
        const crudo = item.Detalle_Items || item.detalleItems;
        if (crudo && typeof crudo === 'object') {
          detalle = crudo;
        } else if (crudo) {
          detalle = JSON.parse(crudo);
        }
      } catch {
        detalle = {};
      }

      map[`${dni}__${estacion}`] = {
        dni,
        estacion,
        puntaje,
        puntajeMax,
        porcentaje,
        notaEscala,
        estado: porcentaje >= UMBRAL_APROBACION_ESTACION ? 'Aprobado' : 'Desaprobado',
        evaluador: item.Evaluador || item.evaluador || '',
        observaciones: item.Observaciones || item.observaciones || '',
        detalle,
        timestamp: item.Timestamp || ''
      };
    });
    return map;
  }, [ecoeDatos]);

  const datosPorEstacion = useMemo(() => {
    return listaEstacionesTotales.map((estacion) => {
      const resultados = Object.values(resultadosMap).filter((r) => r.estacion === estacion);
      const promedio =
        resultados.length > 0
          ? Math.round(resultados.reduce((acc, r) => acc + r.porcentaje, 0) / resultados.length)
          : 0;
      return { estacion, promedio, evaluados: resultados.length };
    });
  }, [listaEstacionesTotales, resultadosMap]);

  const pfoMap = useMemo(() => {
    const map = {};
    pfoDatos.forEach((item) => {
      const dni = String(item.DNI || item.DNI_Estudiante || item.dni || '').trim();
      if (!dni) return;
      if (!map[dni]) map[dni] = [];
      map[dni].push({
        rotacion: item.Modulo || item.Rotacion || item.rotacion || 'Sin rotación',
        rango: item['Rango/Semana'] || item.Rango || '',
        hospital: item['Institución'] || item.Institucion || item.Hospital || item.hospital || '',
        localidad: item.Localidad || item.localidad || '',
        desde: item['Fecha Inicio'] || item.Desde || item.desde || '',
        hasta: item['Fecha Fin'] || item.Hasta || item.hasta || ''
      });
    });

    Object.values(map).forEach((lista) => {
      lista.sort((a, b) => new Date(a.desde || 0) - new Date(b.desde || 0));
    });

    return map;
  }, [pfoDatos]);

  const estudiantesFiltrados = listaEstudiantes.filter((est) => {
    const matchS =
      !searchEcoe ||
      normalizarTexto(est.alumno).includes(normalizarTexto(searchEcoe)) ||
      est.dni.toString().includes(searchEcoe);
    const matchDia = filtroDiaEcoe === 'todos' || normalizarTexto(est.dia) === normalizarTexto(filtroDiaEcoe);
    const matchEstacionUsuario = esAdmin || est.estaciones.some((e) => puedeVerEstacion(e));
    return matchS && matchDia && matchEstacionUsuario;
  });

  const columnasEstaciones = useMemo(() => {
    if (!esAdmin) {
      if (!userEstacion) return [];
      return listaEstacionesTotales.filter(
        (estacion) => normalizarTexto(estacion) === normalizarTexto(userEstacion)
      );
    }

    if (filtroEstacionEcoe !== 'todas') return [filtroEstacionEcoe];

    const estacionesActivas = new Set();
    estudiantesFiltrados.forEach((est) => {
      (est.estaciones || []).forEach((e) => estacionesActivas.add(e));
    });
    return listaEstacionesTotales.filter((e) => estacionesActivas.has(e));
  }, [esAdmin, userEstacion, filtroEstacionEcoe, estudiantesFiltrados, listaEstacionesTotales]);

  const reporteMapa = !esAdmin
    ? []
    : estudiantesFiltrados
        .map((est) => ({
          est,
          filas: est.estaciones
            .filter((estacion) => columnasEstaciones.includes(estacion))
            .map((estacion) => ({
              estacion,
              numero: numeroEstacion(estacion, listaEstacionesTotales),
              resultado: resultadosMap[`${est.dni}__${estacion}`] || null
            }))
            .sort((a, b) => a.numero - b.numero)
        }))
        .filter((g) => g.filas.length > 0)
        .sort((a, b) => a.est.alumno.localeCompare(b.est.alumno, 'es-AR'));

  const filasReporte = reporteMapa.flatMap((g) => g.filas);
  const evaluadasReporte = filasReporte.filter((f) => f.resultado);
  const estacionesReporte = new Set(filasReporte.map((f) => f.estacion)).size;
  const promedioReporte = evaluadasReporte.length
    ? Math.round(evaluadasReporte.reduce((a, f) => a + f.resultado.porcentaje, 0) / evaluadasReporte.length)
    : null;

  const descripcionFiltrosReporte = [
    filtroDiaEcoe !== 'todos' ? `Día: ${filtroDiaEcoe}` : 'Todos los días',
    esAdmin && filtroEstacionEcoe !== 'todas' ? `Estación: ${filtroEstacionEcoe}` : null,
    searchEcoe ? `Búsqueda: "${searchEcoe}"` : null
  ].filter(Boolean).join(' · ');

  const descargarPDFMapaCalor = () => {
    const contenedor = document.getElementById('contenedor-reporte-mapa');
    if (!contenedor || reporteMapa.length === 0) {
      alert('No hay resultados para exportar con los filtros actuales.');
      return;
    }

    const tituloOriginal = document.title;
    const sufijoDia = filtroDiaEcoe !== 'todos' ? `_${filtroDiaEcoe.replace(/\s+/g, '_')}` : '';
    document.title = `ECOE_Resultados${sufijoDia}`;
    contenedor.classList.add('modo-impresion');

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        window.print();
        setTimeout(() => {
          contenedor.classList.remove('modo-impresion');
          document.title = tituloOriginal;
        }, 500);
      });
    });
  };

  const obtenerEstadoCelda = (resultado, asignada) => {
    if (!asignada) {
      return { color: 'bg-slate-50 text-slate-300 border border-slate-100', label: '—', notaLabel: '' };
    }
    if (!esAdmin && resultado !== undefined && resultado !== null) {
      return { color: 'bg-slate-600 text-white font-bold', label: 'Ya evaluado', notaLabel: '' };
    }
    if (!resultado) {
      return { color: 'bg-blue-100 text-blue-800 font-medium', label: 'No iniciado', notaLabel: '' };
    }
    const banda = obtenerBanda(resultado.porcentaje);
    return {
      color: `${banda.bg} ${banda.text} font-bold`,
      label: `${resultado.porcentaje}%`,
      notaLabel: `Nota: ${resultado.notaEscala}`
    };
  };

  const calcularResumenEstudiante = (est) => {
    const estacionesAsignadas = est.estaciones || [];
    let evaluadas = 0;
    let aprobadas = 0;
    let sumaPorcentajes = 0;
    let tieneCriticaAsignada = false;
    let criticaEvaluada = null;

    estacionesAsignadas.forEach((estacion) => {
      const esCritica = esEstacionCritica(estacion);
      if (esCritica) tieneCriticaAsignada = true;

      const r = resultadosMap[`${est.dni}__${estacion}`];
      if (r) {
        evaluadas += 1;
        sumaPorcentajes += r.porcentaje;
        const aprobadaEstacion = r.porcentaje >= UMBRAL_APROBACION_ESTACION;
        if (aprobadaEstacion) aprobadas += 1;
        if (esCritica) criticaEvaluada = aprobadaEstacion;
      }
    });

    const totalAsignadas = estacionesAsignadas.length;
    const promedio = evaluadas > 0 ? Math.round(sumaPorcentajes / evaluadas) : 0;
    const minAprobar = Math.ceil(totalAsignadas * PORCENTAJE_MIN_ESTACIONES_APROBADAS);
    const completo = evaluadas === totalAsignadas && totalAsignadas > 0;
    const criticaDesaprobada = tieneCriticaAsignada && criticaEvaluada === false;

    let resultadoFinal = 'Incompleto';
    if (criticaDesaprobada) {
      resultadoFinal = 'Desaprobado';
    } else if (completo) {
      resultadoFinal = aprobadas >= minAprobar && promedio >= PROMEDIO_MIN_EXAMEN ? 'Aprobado' : 'Desaprobado';
    }

    return {
      evaluadas,
      aprobadas,
      totalAsignadas,
      promedio,
      minAprobar,
      resultadoFinal,
      tieneCriticaAsignada,
      criticaDesaprobada
    };
  };

  const yaEvaluado = (dni, estacion) =>
    !!resultadosMap[`${dni}__${estacion}`] ||
    !!historialLocalEvaluador[`${dni}_${estacion}`] ||
    colaPendientes.some((i) => String(i.dni) === String(dni) && i.estacion === estacion);

  const abrirEstudiante = (est, estacionInicial) => {
    const estacionesVisibles = est.estaciones.filter(puedeVerEstacion);
    if (estacionesVisibles.length === 0) return;

    const estacionesDetalle = {};
    estacionesVisibles.forEach((estacion) => {
      const config = estacionesConfigMap[estacion];
      const claveEvaluacion = `${est.dni}_${estacion}`;
      const resultado = resultadosMap[`${est.dni}__${estacion}`];
      const respaldoLocal = historialLocalEvaluador[claveEvaluacion];
      const pendienteCola = colaPendientes.find(
        (i) => String(i.dni) === String(est.dni) && i.estacion === estacion
      );

      let detalleGuardado =
        resultado?.detalle && Object.keys(resultado.detalle).length > 0
          ? resultado.detalle
          : respaldoLocal?.detalleItems
          ? JSON.parse(respaldoLocal.detalleItems)
          : {};
      let obsGuardada = resultado?.observaciones || respaldoLocal?.observaciones || '';
      let evalGuardado = resultado?.evaluador || respaldoLocal?.evaluador || '';
      let tieneRespuestasPrevias = !!(
        (resultado?.detalle && Object.keys(resultado.detalle).length > 0) ||
        respaldoLocal?.detalleItems
      );

      if (pendienteCola) {
        try {
          if (pendienteCola.detalleItems) {
            detalleGuardado = JSON.parse(pendienteCola.detalleItems);
            tieneRespuestasPrevias = true;
          }
        } catch {
          // Mantiene detalleGuardado si falla el parseo
        }
        obsGuardada = pendienteCola.observaciones ?? obsGuardada;
        evalGuardado = pendienteCola.evaluador || evalGuardado;
      }

      const itemsPuntaje = {};
      if (config) {
        config.categorias.forEach((cat) => {
          cat.items.forEach((item) => {
            itemsPuntaje[item.codigo] = normalizarNota(
              detalleGuardado?.[item.codigo],
              item.opciones?.length ? item.opciones.length - 1 : 2
            );
          });
        });
      }

      estacionesDetalle[estacion] = {
        itemsPuntaje,
        observaciones: obsGuardada,
        evaluador: evalGuardado,
        tieneRespuestasPrevias
      };
    });

    const estacionMeta =
      estacionInicial && estacionesVisibles.includes(estacionInicial)
        ? estacionInicial
        : (!esAdmin && estacionesVisibles.find((e) => !yaEvaluado(est.dni, e))) || estacionesVisibles[0];
    const detalleMeta = estacionesDetalle[estacionMeta];

    setEvaluadorActual(detalleMeta?.evaluador || nombreUsuario || '');
    setEstacionSeleccionada(estacionMeta);
    setEstudianteSeleccionado({ ...est, estaciones: estacionesVisibles, estacionesDetalle });
  };

  const puntajeEstacion = (estacion, itemsPuntaje) => {
    const config = estacionesConfigMap[estacion];
    if (!config) return { puntaje: 0, puntajeMax: 0, porcentaje: 0, notaEscala: 2 };

    let puntaje = 0;

    config.categorias.forEach((cat) => {
      cat.items.forEach((item) => {
        const seleccion = itemsPuntaje[item.codigo] ?? 0;

        puntaje += puntosDeItem(item, seleccion);
      });
    });

    const puntajeMax = config.puntajeMax || 100;
    puntaje = Math.round(puntaje * 10) / 10;
    const porcentaje = puntajeMax > 0 ? Math.round((puntaje / puntajeMax) * 100) : 0;
    const notaEscala = obtenerNotaEscala(porcentaje);
    return { puntaje, puntajeMax, porcentaje, notaEscala };
  };

  const puntajeCategoria = (cat, itemsPuntaje) => {
    let puntajeCat = 0;
    cat.items.forEach((item) => {
      const seleccion = itemsPuntaje[item.codigo] ?? 0;
      puntajeCat += puntosDeItem(item, seleccion);
    });
    return Math.round(puntajeCat * 10) / 10;
  };

  const setNotaItem = (estacion, codigoItem, nota) => {
    setEstudianteSeleccionado((prev) => {
      if (!prev) return prev;
      const detalleEstacion = prev.estacionesDetalle[estacion];
      const nuevosItems = { ...detalleEstacion.itemsPuntaje, [codigoItem]: nota };
      return {
        ...prev,
        estacionesDetalle: {
          ...prev.estacionesDetalle,
          [estacion]: { ...detalleEstacion, itemsPuntaje: nuevosItems }
        }
      };
    });
  };

  const setObservacionEstacion = (estacion, texto) => {
    setEstudianteSeleccionado((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        estacionesDetalle: {
          ...prev.estacionesDetalle,
          [estacion]: { ...prev.estacionesDetalle[estacion], observaciones: texto }
        }
      };
    });
  };

  const guardarFichaEstudiante = async () => {
    if (!estudianteSeleccionado || !estacionSeleccionada || guardando) return;

    if (!evaluadorActual.trim()) {
      alert('Ingresá el nombre del evaluador/a antes de guardar.');
      return;
    }

    setGuardando(true);
    const { dni, alumno, dia, estacionesDetalle } = estudianteSeleccionado;
    const estacion = estacionSeleccionada;
    const detalle = estacionesDetalle[estacion];

    if (!detalle) {
      alert('No se encontró el detalle para esta estación.');
      setGuardando(false);
      return;
    }

    const { puntaje, puntajeMax, porcentaje } = puntajeEstacion(estacion, detalle.itemsPuntaje);
    const estado = porcentaje >= UMBRAL_APROBACION_ESTACION ? 'Aprobado' : 'Desaprobado';

    const idEvaluacion = `${dni}_${estacion}`;
    const detalleSerializado = JSON.stringify(detalle.itemsPuntaje);

    const nuevoRegistro = {
      accion: 'guardar_ecoe',
      idEvaluacion: idEvaluacion,
      dni,
      nombre: alumno,
      estacion,
      dia,
      puntajeTotal: puntaje,
      puntajeMaxEstacion: puntajeMax,
      porcentajeLogro: porcentaje,
      estado,
      evaluador: evaluadorActual.trim(),
      detalleItems: detalleSerializado,
      observaciones: detalle.observaciones || '',
      timestamp: new Date().toISOString()
    };

    setHistorialLocalEvaluador((prev) => ({
      ...prev,
      [idEvaluacion]: {
        evaluador: evaluadorActual.trim(),
        detalleItems: detalleSerializado,
        observaciones: detalle.observaciones || '',
        timestamp: nuevoRegistro.timestamp
      }
    }));

    setEcoeDatos((prev) => {
      const index = prev.findIndex(
        (p) => String(p.ID_Evaluacion || p.idEvaluacion) === String(idEvaluacion) ||
               (String(p.DNI_Estudiante || p.dni) === String(dni) && String(p.Estacion || p.estacion) === String(estacion))
      );

      const filaActualizada = {
        ID_Evaluacion: idEvaluacion,
        DNI_Estudiante: dni,
        Nombre_Estudiante: alumno,
        Estacion: estacion,
        Evaluador: evaluadorActual.trim(),
        Puntaje_Total: puntaje,
        Puntaje_Max_Estacion: puntajeMax,
        Porcentaje_Logro: porcentaje,
        Estado: estado,
        Detalle_Items: detalleSerializado,
        Observaciones: detalle.observaciones || '',
        Timestamp: nuevoRegistro.timestamp
      };

      if (index >= 0) {
        const copia = [...prev];
        copia[index] = { ...copia[index], ...filaActualizada };
        return copia;
      }
      return [...prev, filaActualizada];
    });

    setColaPendientes((prev) => [
      ...prev.filter((item) => String(item.idEvaluacion) !== String(idEvaluacion)),
      nuevoRegistro
    ]);

    setGuardando(false);
    setEstadoGuardado({
      tipo: 'info',
      texto: navigator.onLine
        ? `La evaluación de ${alumno} — ${estacion} se agregó a la cola de envío. El navegador no permite confirmar desde aquí que Google Sheets la haya registrado.`
        : `La evaluación de ${alumno} — ${estacion} quedó guardada en este dispositivo y pendiente de sincronización. No cierres esta sesión hasta recuperar la conexión.`
    });
    setEstudianteSeleccionado(null);
  };

  const resultadoGuardado = (dni, estacion) => resultadosMap[`${dni}__${estacion}`] || null;

  const descargarPDFEstacionActual = () => {
    if (!estudianteSeleccionado || !estacionSeleccionada) {
      alert('Seleccioná una estación antes de descargar el PDF.');
      return;
    }

    const tituloOriginal = document.title;
    const nombreArchivo = `ECOE_${estacionSeleccionada.replace(/\s+/g, '_')}_${estudianteSeleccionado.alumno.replace(/\s+/g, '_')}`;

    const modalContenedor = document.querySelector('.contenedor-modal-ecoe');
    const modalContent = document.getElementById('modal-evaluacion-contenido');

    if (!modalContenedor || !modalContent) {
      alert('No se encontró el contenido de la evaluación para generar el PDF.');
      return;
    }

    document.title = nombreArchivo;
    modalContenedor.classList.add('modo-impresion');
    modalContent.classList.add('modo-impresion');

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        window.print();

        setTimeout(() => {
          modalContenedor.classList.remove('modo-impresion');
          modalContent.classList.remove('modo-impresion');
          document.title = tituloOriginal;
        }, 500);
      });
    });
  };

  const tiempoExcedido = segundosTranscurridos >= LIMITE_SEGUNDOS_ESTACION;
  const tiempoAdvertencia =
    segundosTranscurridos >= LIMITE_SEGUNDOS_ESTACION - 120 && !tiempoExcedido;

  return (
    <div className="ecoe-root ecoe-container-full space-y-6 py-6">
      {estadoGuardado && (
        <div className={`ecoe-notificacion no-imprimir ${estadoGuardado.tipo === 'error' ? 'ecoe-notificacion-error' : 'ecoe-notificacion-info'}`} role="status">
          <span className="ecoe-notificacion-icono" aria-hidden="true">ⓘ</span>
          <p>{estadoGuardado.texto}</p>
          <button type="button" aria-label="Cerrar aviso" onClick={() => setEstadoGuardado(null)}>×</button>
        </div>
      )}
      <EncabezadoECOE
        vista={vista}
        setVista={setVista}
        totalEstudiantes={listaEstudiantes.length}
        totalEstaciones={listaEstacionesTotales.length}
        esAdmin={esAdmin}
      />

      <div className="bg-white rounded-xl p-4 border border-slate-200 shadow-sm flex flex-col sm:flex-row justify-between items-center gap-4 no-imprimir">
        <p className="text-xs text-slate-500">
          Gestión de evaluaciones clínicas estructuradas por estación.
          {!esAdmin && userEstacion ? ` Estación asignada: ${userEstacion}.` : ''}
        </p>
        <div className="flex items-center gap-3">
          {onlineStatus ? (
            <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-600 bg-emerald-50 px-3 py-1.5 rounded-lg border border-emerald-200">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span> Online
            </span>
          ) : (
            <span className="flex items-center gap-1.5 text-xs font-semibold text-rose-600 bg-rose-50 px-3 py-1.5 rounded-lg border border-rose-200">
              <span className="w-2 h-2 rounded-full bg-rose-500"></span> Sin Conexión (Modo Offline Activo)
            </span>
          )}
          {colaPendientes.length > 0 && (
            <span className="text-xs font-bold text-amber-700 bg-amber-50 px-3 py-1.5 rounded-lg border border-amber-200" role="status">
              Pendientes de sincronizar: {colaPendientes.length}
            </span>
          )}
          <div className="ecoe-actualizacion">
            {ultimaActualizacion && (
              <span aria-live="polite">Actualizado: {ultimaActualizacion.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}</span>
            )}
            <button
              type="button"
              className="ecoe-btn-actualizar"
              onClick={cargarDatos}
              disabled={loadingEcoe}
              aria-label="Actualizar datos de ECOE"
            >
              <span aria-hidden="true">↻</span> {loadingEcoe ? 'Actualizando…' : 'Actualizar datos'}
            </button>
          </div>
        </div>
      </div>

      {errorCarga && (
        <div className="ecoe-error-carga no-imprimir" role="alert">
          <div>
            <strong>No se pudieron actualizar los datos</strong>
            <p>{errorCarga}</p>
          </div>
          <button type="button" onClick={cargarDatos} disabled={loadingEcoe}>
            {loadingEcoe ? 'Reintentando…' : 'Reintentar'}
          </button>
        </div>
      )}

      {!esAdmin && !userEstacion && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold rounded-xl p-4 no-imprimir">
          Tu usuario no tiene una estación asignada. Contactá a un administrador.
        </div>
      )}

      {loadingEcoe ? (
        <div className="bg-white rounded-xl p-12 text-center border border-slate-200 no-imprimir">
          <div className="animate-spin w-8 h-8 border-2 border-blue-600 border-t-transparent rounded-full mx-auto mb-3"></div>
          <p className="text-xs font-semibold text-slate-500">Cargando datos de ECOE...</p>
        </div>
      ) : vista === 'analisis' && esAdmin ? (
        <div className="space-y-6">
          <div className="bg-white rounded-xl p-4 border border-slate-200 shadow-sm flex flex-col sm:flex-row justify-between items-center gap-4 no-imprimir">
            <div>
              <h3 className="text-sm font-bold text-slate-800">Panel de Análisis y Estadísticas ECOE</h3>
              <p className="text-xs text-slate-500">
                Métricas de rendimiento global o filtradas por estudiante y/o día.
              </p>
            </div>

            <div className="flex items-center gap-3 flex-wrap justify-end">
              <select
                value={diaFiltroAnalisis || ''}
                onChange={(e) => setDiaFiltroAnalisis(e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              >
                <option value="">-- Todos los días --</option>
                {listaDiasAnalisis.map((dia) => (
                  <option key={dia} value={dia}>
                    Día: {dia}
                  </option>
                ))}
              </select>

              <select
                value={dniFiltroAnalisis || ''}
                onChange={(e) => setDniFiltroAnalisis(e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              >
                <option value="">-- Todos los alumnos (Global) --</option>
                {listaEstudiantes && listaEstudiantes.map((est) => (
                  <option key={est.dni} value={est.dni}>
                    {est.alumno} (DNI: {est.dni})
                  </option>
                ))}
              </select>

              <button
                onClick={() => {
                  const alumnoSeleccionado = listaEstudiantes?.find(
                    (e) => e.dni === dniFiltroAnalisis
                  );
                  const nombreAlumno = alumnoSeleccionado
                    ? alumnoSeleccionado.alumno
                    : 'Todos los alumnos';
                  const nombreDia = diaFiltroAnalisis
                    ? ` - Día ${diaFiltroAnalisis}`
                    : '';

                  const tituloAnterior = document.title;
                  document.title = `Análisis - ${nombreAlumno}${nombreDia}`;

                  const contenedor = document.getElementById('contenedor-analisis-impresion');
                  contenedor.classList.add('modo-impresion');

                  window.print();

                  setTimeout(() => {
                    contenedor.classList.remove('modo-impresion');
                    document.title = tituloAnterior;
                  }, 500);
                }}
                className="bg-slate-900 hover:bg-slate-800 text-white font-bold px-4 py-2 rounded-lg text-xs transition-colors flex items-center gap-2 shadow-sm cursor-pointer"
              >
                <span>📄 Descargar Análisis en PDF</span>
              </button>
            </div>
          </div>

          <div id="contenedor-analisis-impresion" className="space-y-4">
            <div className="hidden print:block bg-slate-100 p-4 rounded-xl border border-slate-300 mb-4">
              <h1 className="text-sm font-bold text-slate-900">
                Reporte de Análisis ECOE — {
                  dniFiltroAnalisis
                    ? (listaEstudiantes?.find(e => e.dni === dniFiltroAnalisis)?.alumno || dniFiltroAnalisis)
                    : 'Vista Global (Todos los alumnos)'
                }
                {diaFiltroAnalisis ? ` — Día ${diaFiltroAnalisis}` : ''}
              </h1>
              <p className="text-[10px] text-slate-500">
                Sistema PFO - Medicina | Fecha de emisión: {new Date().toLocaleDateString()}
              </p>
            </div>

            <VistaAnalisisResultados
              datosPorEstacion={datosPorEstacion}
              resultadosMap={resultadosMap}
              dniFiltro={dniFiltroAnalisis}
              diaFiltro={diaFiltroAnalisis}
              listaEstudiantes={listaEstudiantes}
            />
          </div>
        </div>
      ) : vista === 'especificaciones' && esAdmin ? (
        <TablaEspecificaciones apiUrl={API_URL} actualizado={ultimaActualizacion} />
      ) : vista === 'portafolio' && esAdmin ? (
        <VistaPortafolio
          listaEstudiantes={listaEstudiantes}
          resultadosMap={resultadosMap}
          calcularResumenEstudiante={calcularResumenEstudiante}
          dniSeleccionado={dniPortafolio}
          setDniSeleccionado={setDniPortafolio}
          pfoMap={pfoMap}
        />
      ) : (
        <>
          <div className="bg-white rounded-xl p-4 border border-slate-200 shadow-sm flex flex-wrap items-center gap-4 text-xs no-imprimir">
            <span className="font-bold text-slate-600 uppercase tracking-wider">Leyenda:</span>
            {!esAdmin && (
              <div className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-slate-600 inline-block"></span><span>Ya evaluado (editable)</span></div>
            )}
            {esAdmin && BANDAS.map((b, i) => (
              <div key={i} className="flex items-center gap-1.5">
                <span className={`w-3 h-3 rounded ${b.bg} inline-block`}></span>
                <span>
                  {b.nombre} {b.min > 0 ? `(≥${b.min}%)` : '(<60%)'}
                </span>
              </div>
            ))}
            <div className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-blue-100 border border-blue-200 inline-block"></span><span>Asignada, no iniciado</span></div>
            <div className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-slate-50 border border-slate-200 inline-block"></span><span>No le corresponde esta estación</span></div>
            {esAdmin && (
              <div className="flex items-center gap-1.5 text-rose-700 font-semibold">
                <span className="w-3 h-3 rounded bg-rose-100 border border-rose-300 inline-block"></span>
                <span>Estación crítica obligatoria (≥{UMBRAL_APROBACION_ESTACION}%): {ESTACION_CRITICA_OBLIGATORIA}</span>
              </div>
            )}
          </div>

          <div className="bg-white rounded-xl p-6 border border-slate-200 shadow-sm space-y-4 no-imprimir">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">Buscar Estudiante</label>
                <input
                  type="text"
                  placeholder="Nombre o DNI..."
                  value={searchEcoe}
                  onChange={(e) => setSearchEcoe(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">Filtrar por Día</label>
                <select
                  value={filtroDiaEcoe}
                  onChange={(e) => setFiltroDiaEcoe(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                >
                  <option value="todos">Todos los días</option>
                  {listaDiasMapa.map((dia) => (
                    <option key={dia} value={dia}>{dia}</option>
                  ))}
                </select>
              </div>
              {esAdmin && (
                <div>
                  <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">Filtrar por Estación</label>
                  <select
                    value={filtroEstacionEcoe}
                    onChange={(e) => setFiltroEstacionEcoe(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  >
                    <option value="todas">Todas las estaciones</option>
                    {listaEstacionesTotales.map((est) => (
                      <option key={est} value={est}>{est}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {esAdmin && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-[11px] text-slate-500">
                El PDF agrupa los resultados por estudiante según los filtros aplicados.
              </p>
              <button
                type="button"
                onClick={descargarPDFMapaCalor}
                disabled={reporteMapa.length === 0}
                className="bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold px-4 py-2.5 rounded-xl text-xs transition-colors flex items-center gap-1.5 shadow-sm"
              >
                📄 Descargar PDF de resultados
              </button>
            </div>
            )}
          </div>

          {estudiantesFiltrados.length === 0 ? (
            <div className="bg-white rounded-xl p-12 text-center border border-slate-200 no-imprimir">
              <p className="text-xs font-semibold text-slate-500">No se encontraron estudiantes con los filtros seleccionados.</p>
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden no-imprimir">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse ecoe-table-fixed">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                      <th className="p-3 sticky left-0 bg-slate-50 z-10 ecoe-col-estudiante">Estudiante / Día</th>
                      {columnasEstaciones.map((est, i) => (
                        <th key={i} className="p-3 text-center min-w-[50px] truncate max-w-[60px]" title={esEstacionCritica(est) ? `${est} (Estación crítica obligatoria)` : est}>
                          {est}
                        </th>
                      ))}
                      {esAdmin && <th className="p-3 text-center min-w-[90px]">Promedio / Nota</th>}
                      <th className="p-3 text-center min-w-[90px]">{esAdmin ? 'Resultado' : 'Estado'}</th>
                      <th className="p-3 text-center">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {estudiantesFiltrados.map((est, idx) => {
                      const resumen = calcularResumenEstudiante(est);
                      const propias = est.estaciones.filter(puedeVerEstacion);
                      const finalizado = !esAdmin && propias.every((e) => yaEvaluado(est.dni, e));
                      const banda = obtenerBanda(resumen.promedio);
                      return (
                        <tr key={idx} className="hover:bg-slate-50/80 transition-colors">
                          <td className="p-3 sticky left-0 bg-white font-bold text-slate-800 z-10 shadow-sm ecoe-col-estudiante">
                            {est.alumno}
                            <div className="flex items-center gap-2 mt-0.5">
                              <span className="text-[10px] font-normal text-slate-400">DNI: {est.dni}</span>
                              <span className="text-[9px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-semibold uppercase">{est.dia || 'S/D'}</span>
                            </div>
                          </td>
                          {columnasEstaciones.map((estacion, eIdx) => {
                            const asignada = est.estaciones.includes(estacion);
                            const resultado = resultadosMap[`${est.dni}__${estacion}`]
                              || (!esAdmin && yaEvaluado(est.dni, estacion) ? {} : undefined);
                            const estado = obtenerEstadoCelda(resultado, asignada);
                            return (
                              <td key={eIdx} className="p-0.5 text-center">
                                <div
                                  className={`rounded-lg py-0.5 px-0.5 text-[9px] shadow-sm flex flex-col items-center justify-center gap-0 ${asignada ? 'cursor-pointer hover:scale-105' : ''} transition-transform ${estado.color}`}
                                  title={
                                    !asignada ? `${estacion}: no asignada`
                                      : esAdmin && resultado ? `${estacion}: ${estado.label} (${estado.notaLabel}) — click para ver o editar`
                                      : `${estacion}: ${estado.label} — click para abrir o editar`
                                  }
                                  onClick={() => asignada && abrirEstudiante(est, estacion)}
                                >
                                  <span>{estado.label}</span>
                                  {estado.notaLabel && (
                                    <span className="text-[8px] opacity-95 font-semibold bg-black/10 px-1 rounded">
                                      {estado.notaLabel}
                                    </span>
                                  )}
                                </div>
                              </td>
                            );
                          })}
                          {esAdmin && (
                            <td className="p-1 text-center">
                              {resumen.evaluadas > 0 ? (
                                <div className={`rounded-lg px-2 py-1 text-[11px] font-bold ${banda.bg} ${banda.text}`}>
                                  {resumen.promedio}% · Nota: {obtenerNotaEscala(resumen.promedio)}
                                  {resumen.evaluadas < resumen.totalAsignadas && (
                                    <span className="block text-[9px] font-semibold">
                                      Parcial: {resumen.evaluadas} de {resumen.totalAsignadas}
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                            </td>
                          )}
                          <td className="p-1 text-center">
                            {esAdmin ? (
                              <div className="flex flex-col items-center gap-0.5">
                                <span
                                  className={`text-[10px] font-bold px-2 py-1 rounded-lg ${
                                    resumen.resultadoFinal === 'Aprobado'
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : resumen.resultadoFinal === 'Desaprobado'
                                      ? 'bg-rose-50 text-rose-700'
                                      : 'bg-slate-100 text-slate-500'
                                  }`}
                                >
                                  {resumen.evaluadas}/{resumen.totalAsignadas} · {resumen.resultadoFinal}
                                </span>
                                {resumen.criticaDesaprobada && (
                                  <span className="text-[9px] font-semibold text-rose-600 leading-tight">
                                    PCR &lt; {UMBRAL_APROBACION_ESTACION}%
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className={`text-[10px] font-bold px-2 py-1 rounded-lg ${finalizado ? 'bg-slate-200 text-slate-700' : 'bg-blue-50 text-blue-700'}`}>
                                {finalizado ? 'Examen finalizado' : 'Pendiente'}
                              </span>
                            )}
                          </td>
                          <td className="p-2 text-center">
                            <button
                              onClick={() => abrirEstudiante(est)}
                              className="bg-blue-50 text-blue-600 hover:bg-blue-100 font-bold px-3 py-1 rounded-lg text-xs transition-colors"
                            >
                              {finalizado ? 'Editar evaluación' : 'Evaluar estudiante'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {esAdmin && (
          <div id="contenedor-reporte-mapa" className="ecoe-reporte-mapa">
            <MembretePDF />

            <div className="ecoe-reporte-titulo">
              <h2>Resultados ECOE por estudiante</h2>
              <p>
                {descripcionFiltrosReporte} · Emitido el {new Date().toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' })}
              </p>
            </div>

            <div className="ecoe-reporte-kpis">
              <div><span>Estudiantes</span><strong>{reporteMapa.length}</strong></div>
              <div><span>Estaciones</span><strong>{estacionesReporte}</strong></div>
              <div><span>Evaluaciones</span><strong>{evaluadasReporte.length}/{filasReporte.length}</strong></div>
              <div><span>Promedio general</span><strong>{promedioReporte !== null ? `${promedioReporte}%` : '—'}</strong></div>
            </div>

            {reporteMapa.map(({ est, filas }) => {
              const resumen = calcularResumenEstudiante(est);
              return (
                <table key={est.dni} className="ecoe-reporte-tabla ecoe-reporte-alumno">
                  <thead>
                    <tr className="ecoe-reporte-espaciador"><th colSpan={9}></th></tr>
                    <tr className="ecoe-reporte-estacion">
                      <th colSpan={9}>
                        <span className="ecoe-reporte-estacion-nombre">{est.alumno}</span>
                        <span className="ecoe-reporte-estacion-resumen">
                          {resumen.evaluadas > 0
                            ? `Promedio: ${resumen.promedio}% · Nota: ${obtenerNotaEscala(resumen.promedio)}`
                            : 'Promedio: —'}
                          {resumen.evaluadas < resumen.totalAsignadas
                            ? ` (parcial: ${resumen.evaluadas} de ${resumen.totalAsignadas} estaciones)`
                            : ''}
                          {resumen.criticaDesaprobada
                            ? ` · Desaprobado por ${ESTACION_CRITICA_OBLIGATORIA} (<${UMBRAL_APROBACION_ESTACION}%)`
                            : ''}
                        </span>
                      </th>
                    </tr>
                    <tr className="ecoe-reporte-columnas">
                      <th className="col-num">N° est.</th>
                      <th className="col-alumno">Nombre estación</th>
                      <th>DNI</th>
                      <th>Día</th>
                      <th className="col-centro">Puntaje</th>
                      <th className="col-centro">%</th>
                      <th className="col-centro">Nota</th>
                      <th className="col-centro">Estado</th>
                      <th>Evaluador/a</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filas.map(({ estacion, numero, resultado }) => {
                      const claseEstado = !resultado
                        ? 'ecoe-estado-pendiente'
                        : resultado.porcentaje >= UMBRAL_APROBACION_ESTACION
                        ? 'ecoe-estado-aprobado'
                        : 'ecoe-estado-desaprobado';
                      return (
                        <tr key={estacion}>
                          <td className="col-num">{numero}</td>
                          <td className="col-alumno">
                            {estacion}
                            {esEstacionCritica(estacion) ? ' (Crítica)' : ''}
                          </td>
                          <td>{est.dni}</td>
                          <td>{est.dia || 'S/D'}</td>
                          <td className="col-centro">{resultado ? `${resultado.puntaje}/${resultado.puntajeMax}` : '—'}</td>
                          <td className="col-centro col-fuerte">{resultado ? `${resultado.porcentaje}%` : '—'}</td>
                          <td className="col-centro col-fuerte">{resultado ? resultado.notaEscala : '—'}</td>
                          <td className="col-centro">
                            <span className={`ecoe-estado ${claseEstado}`}>
                              {resultado ? resultado.estado : 'Pendiente'}
                            </span>
                          </td>
                          <td>{resultado?.evaluador || '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="ecoe-reporte-espaciador"><td colSpan={9}></td></tr>
                  </tfoot>
                </table>
              );
            })}
          </div>
          )}
        </>
      )}

      {estudianteSeleccionado && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4 contenedor-modal-ecoe ecoe-modal-backdrop">
          <div
            id="modal-evaluacion-contenido"
            role="dialog"
            aria-modal="true"
            aria-label={`Evaluación ECOE de ${estudianteSeleccionado.alumno}`}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[90vh] overflow-y-auto p-6 space-y-6 ecoe-modal-card"
          >
            <MembretePDF />

            <div className="flex justify-between items-start border-b border-slate-100 pb-4">
              <div>
                <span className="text-[10px] font-bold text-blue-600 uppercase tracking-wider block">Evaluación Clínica Individual - ECOE</span>
                <h3 className="text-lg font-black text-slate-900">{estudianteSeleccionado.alumno}</h3>
                <p className="text-xs text-slate-500">DNI: {estudianteSeleccionado.dni} · {estudianteSeleccionado.dia || 'Día sin definir'}</p>
              </div>
              <button
                onClick={() => setEstudianteSeleccionado(null)}
                className="bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold w-8 h-8 rounded-full flex items-center justify-center transition-colors no-imprimir"
              >
                ✕
              </button>
            </div>

            {(() => {
              const resumen = calcularResumenEstudiante(estudianteSeleccionado);
              if (!esAdmin) return null;
              return (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="bg-slate-50 rounded-xl p-3 border border-slate-100">
                      <p className="text-[10px] font-bold text-slate-500 uppercase">Evaluadas</p>
                      <p className="text-lg font-black text-slate-800">{resumen.evaluadas}/{resumen.totalAsignadas}</p>
                    </div>
                    <div className="bg-slate-50 rounded-xl p-3 border border-slate-100">
                      <p className="text-[10px] font-bold text-slate-500 uppercase">Aprobadas</p>
                      <p className="text-lg font-black text-slate-800">{resumen.aprobadas} <span className="text-xs font-medium text-slate-400">(mín. {resumen.minAprobar})</span></p>
                    </div>
                    <div className="bg-slate-50 rounded-xl p-3 border border-slate-100">
                      <p className="text-[10px] font-bold text-slate-500 uppercase">Promedio</p>
                      <p className="text-lg font-black text-slate-800">{resumen.promedio}%</p>
                    </div>
                    <div className={`rounded-xl p-3 border ${resumen.resultadoFinal === 'Aprobado' ? 'bg-emerald-50 border-emerald-100' : resumen.resultadoFinal === 'Desaprobado' ? 'bg-rose-50 border-rose-100' : 'bg-slate-50 border-slate-100'}`}>
                      <p className="text-[10px] font-bold text-slate-500 uppercase">Resultado ECOE</p>
                      <p className="text-lg font-black text-slate-800">{resumen.resultadoFinal}</p>
                    </div>
                  </div>
                  {resumen.criticaDesaprobada && (
                    <div className="bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold rounded-xl px-3 py-2">
                      Desaprobado por estación crítica: no alcanzó el mínimo de {UMBRAL_APROBACION_ESTACION}% (Nota 4) en {ESTACION_CRITICA_OBLIGATORIA}.
                    </div>
                  )}
                </div>
              );
            })()}

            <div>
              <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">Evaluador/a (Docente a cargo)</label>
              <input
                type="text"
                placeholder="Nombre y apellido del docente evaluador"
                value={evaluadorActual}
                onChange={(e) => setEvaluadorActual(e.target.value)}
                className="w-full sm:w-96 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
            </div>

            <div className="space-y-3">
              <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider no-imprimir">Estación a evaluar</h4>
              <div className="flex flex-wrap gap-2 no-imprimir">
                {estudianteSeleccionado.estaciones.map((estacion, idx) => {
                  const detalle = estudianteSeleccionado.estacionesDetalle[estacion];
                  const guardado = resultadoGuardado(estudianteSeleccionado.dni, estacion);
                  const { porcentaje, notaEscala } = esAdmin
                    ? puntajeEstacion(estacion, detalle.itemsPuntaje)
                    : { porcentaje: 0, notaEscala: 0 };
                  const activa = estacionSeleccionada === estacion;
                  const aprobada = porcentaje >= UMBRAL_APROBACION_ESTACION;
                  const evaluada = !!guardado || yaEvaluado(estudianteSeleccionado.dni, estacion);
                  return (
                    <button
                      key={idx}
                      onClick={() => setEstacionSeleccionada(estacion)}
                      className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold border transition-colors ${
                        activa
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <span>{estacion}</span>
                      {esEstacionCritica(estacion) && (
                        <span className={`text-[9px] uppercase px-1.5 py-0.5 rounded ${activa ? 'bg-rose-500 text-white' : 'bg-rose-100 text-rose-700'}`}>
                          Crítica
                        </span>
                      )}
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded flex items-center gap-1 ${
                          activa ? 'bg-white/20 text-white' : !esAdmin ? 'bg-slate-100 text-slate-600' : aprobada ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
                        }`}
                      >
                        {esAdmin ? `${porcentaje}% (Nota: ${notaEscala})` : evaluada ? 'Ya evaluado · Editable' : 'Sin evaluar'}
                      </span>
                    </button>
                  );
                })}
              </div>

              {estacionSeleccionada && estudianteSeleccionado.estacionesDetalle[estacionSeleccionada] && (() => {
                const estacion = estacionSeleccionada;
                const config = estacionesConfigMap[estacion];
                const detalle = estudianteSeleccionado.estacionesDetalle[estacion];
                const yaEstabaEvaluada = !esAdmin && yaEvaluado(estudianteSeleccionado.dni, estacion);
                const calculoVivo = puntajeEstacion(estacion, detalle.itemsPuntaje);
                const { puntaje, puntajeMax, porcentaje, notaEscala } = calculoVivo;
                const aprobada = porcentaje >= UMBRAL_APROBACION_ESTACION;

                return (
                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <div className="flex items-center justify-between px-4 py-3 bg-slate-50 border-b border-slate-200">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-slate-800">{estacion}</span>
                        {esEstacionCritica(estacion) && (
                          <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-rose-100 text-rose-700 border border-rose-200">
                            Estación crítica obligatoria (mín. {UMBRAL_APROBACION_ESTACION}%)
                          </span>
                        )}
                      </div>
                      {esAdmin ? (
                        <span className={`text-[10px] font-bold px-2.5 py-1 rounded-lg ${aprobada ? 'bg-emerald-500 text-white' : 'bg-rose-500 text-white'}`}>
                          {puntaje}/{puntajeMax} pts · {porcentaje}% — <span className="underline">Nota: {notaEscala}</span>
                        </span>
                      ) : (
                        <span className={`text-[10px] font-bold px-2.5 py-1 rounded-lg ${yaEstabaEvaluada ? 'bg-amber-100 text-amber-800' : 'bg-slate-200 text-slate-600'}`}>
                          {yaEstabaEvaluada ? 'Ya evaluado · Modo corrección' : 'Evaluación en curso'}
                        </span>
                      )}
                    </div>

                    <div className="p-4 space-y-4">
                      {yaEstabaEvaluada && (
                        <div className="bg-amber-50 border border-amber-200 text-amber-900 text-xs rounded-xl px-3 py-2 no-imprimir space-y-0.5" role="status">
                          <p>
                            Esta estación ya había sido guardada. Podés cambiar las respuestas y tocar <strong>Guardar evaluación</strong> para actualizar el registro.
                          </p>
                          {!detalle.tieneRespuestasPrevias && (
                            <p className="text-[11px] text-amber-800">
                              Nota: el servidor no devolvió el detalle de ítems previos en este navegador; revisá y marcá las respuestas antes de guardar.
                            </p>
                          )}
                        </div>
                      )}
                      {config && (
                        <div className="ecoe-estacion-resumen no-imprimir">
                          <div>
                            <span className="ecoe-resumen-label">Lista de cotejo</span>
                            <strong>{config.categorias.reduce((total, categoria) => total + categoria.items.length, 0)} ítems</strong>
                          </div>
                          {esAdmin && (
                            <>
                              <div>
                                <span className="ecoe-resumen-label">Puntaje actual</span>
                                <strong>{puntaje} / {puntajeMax} puntos</strong>
                              </div>
                              <div>
                                <span className="ecoe-resumen-label">Umbral de aprobación</span>
                                <strong>{UMBRAL_APROBACION_ESTACION}%</strong>
                              </div>
                            </>
                          )}
                        </div>
                      )}
                      {!config ? (
                        <p className="text-xs text-slate-400 italic">
                          No hay lista de cotejo cargada para "{estacion}" en la hoja Estaciones_ConfigECOE.
                        </p>
                      ) : (
                        <>
                        {config.categorias.map((cat, catIdx) => {
                          const puntajeCat = puntajeCategoria(cat, detalle.itemsPuntaje);

                          const sectionColors = [
                            "bg-blue-100/90 border-blue-100 text-blue-900",
                            "bg-emerald-100/90 border-emerald-100 text-emerald-900",
                            "bg-purple-100/90 border-purple-100 text-purple-900",
                            "bg-amber-100/90 border-amber-100 text-amber-900",
                            "bg-rose-100/90 border-rose-100 text-rose-900",
                            "bg-cyan-100/90 border-cyan-100 text-cyan-900",
                          ];

                          const currentStyle = sectionColors[catIdx % sectionColors.length];

                          return (
                            <div key={catIdx} className={`p-3 rounded-xl border ${currentStyle} space-y-2 shadow-sm`}>
                              <div className="flex justify-between items-center">
                                <span className="text-[11px] font-bold uppercase tracking-wide">{cat.nombre}</span>
                                {esAdmin && (
                                  <span className="text-[10px] font-semibold opacity-75">{puntajeCat}/{cat.puntajeMaxCategoria} pts</span>
                                )}
                              </div>
                              <div className="space-y-2">
                                {cat.items.map((item, itemIdx) => {
                                  const nota = detalle.itemsPuntaje[item.codigo] ?? 0;
                                  const esMulti = !!item.opciones && item.opciones.length > 0;
                                  const opcionActual = esMulti ? item.opciones[nota] : null;
                                  const puntosItem = Math.round(puntosDeItem(item, nota) * 10) / 10;

                                  return (
                                    <div key={itemIdx} className="bg-slate-50 rounded-lg px-3 py-2 space-y-1.5">
                                      <div className="flex justify-between items-start gap-2">
                                        <span className="flex-1 text-xs text-slate-700">
                                          {item.codigo ? <span className="font-semibold text-slate-500 mr-1">{item.codigo}</span> : null}
                                          <DescripcionItem descripcion={item.descripcion} />
                                        </span>
                                        {esAdmin && (
                                          <span className="text-[10px] font-bold text-slate-400 whitespace-nowrap">{puntosItem}/{item.puntajeMax} pts</span>
                                        )}
                                      </div>
                                      <div className="flex gap-1 no-imprimir">
                                        {esMulti
                                          ? item.opciones.map((op, n) => {
                                              const est = ESTILOS_OPCION[op.color];
                                              const activo = nota === n;
                                              return (
                                                <button
                                                  key={op.color}
                                                  type="button"
                                                  onClick={() => setNotaItem(estacion, item.codigo, n)}
                                                  className={`flex-1 rounded-md py-1 font-bold border transition-all leading-tight ${
                                                    activo ? `${est.activo} ring-2 ring-offset-1 ring-slate-400` : est.inactivo
                                                  }`}
                                                >
                                                  <span className="block text-[11px]">{est.nombre}</span>
                                                  {esAdmin && (
                                                    <span className="block text-[10px] font-semibold opacity-80">{op.puntaje} pts</span>
                                                  )}
                                                </button>
                                              );
                                            })
                                          : [0, 1].map((n) => {
                                              const iconoLabel = n === 0 ? "❌" : "✅";
                                              const colorActivo =
                                                n === 0
                                                  ? nota === n ? "bg-red-600 border-red-600 text-white shadow-sm" : "bg-white border-slate-200 hover:bg-red-50"
                                                  : nota === n ? "bg-emerald-600 border-emerald-600 text-white shadow-sm" : "bg-white border-slate-200 hover:bg-emerald-50";
                                              return (
                                                <button
                                                  key={n}
                                                  type="button"
                                                  onClick={() => setNotaItem(estacion, item.codigo, n)}
                                                  className={`flex-1 rounded-md py-1.5 text-sm font-bold border transition-all ${colorActivo} ${
                                                    nota === n ? 'ring-2 ring-offset-1 ring-slate-400' : 'text-slate-500'
                                                  }`}
                                                >
                                                  {iconoLabel}
                                                </button>
                                              );
                                            })}
                                      </div>
                                      <div className="hidden modo-impresion text-[11px] font-bold text-slate-700">
                                        {esMulti
                                          ? `Calificación otorgada: ${opcionActual ? opcionActual.color.toUpperCase() : '—'}${esAdmin ? ` (${puntosItem}/${item.puntajeMax} pts)` : ''}`
                                          : `Calificación otorgada: ${nota} / 1`}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}

                        <div>
                          <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">Observaciones de la estación</label>
                          <textarea
                            rows={3}
                            placeholder="Comentarios del docente sobre el desempeño en esta estación..."
                            value={detalle.observaciones}
                            onChange={(e) => setObservacionEstacion(estacion, e.target.value)}
                            className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 resize-none no-imprimir"
                          />
                          <div className="hidden modo-impresion text-xs text-slate-700 bg-slate-50 p-2 rounded border border-slate-200">
                            {detalle.observaciones || 'Sin observaciones registradas.'}
                          </div>
                        </div>
                        </>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>

            <div className="flex flex-wrap justify-between items-center gap-3 pt-4 border-t border-slate-100">
              <button
                onClick={descargarPDFEstacionActual}
                className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold px-4 py-2.5 rounded-xl text-xs transition-colors flex items-center gap-1.5 no-imprimir shadow-sm"
              >
                📄 Descargar PDF Estación
              </button>

              <div className="flex items-center gap-3 no-imprimir">
                <div
                  role="timer"
                  aria-live="off"
                  title="Tiempo transcurrido en la estación (referencia máxima: 10:00 min)"
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold tabular-nums transition-colors ${
                    tiempoExcedido
                      ? 'bg-rose-50 border-rose-300 text-rose-700 animate-pulse'
                      : tiempoAdvertencia
                      ? 'bg-amber-50 border-amber-300 text-amber-800'
                      : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  <span aria-hidden="true">⏱</span>
                  <span>{formatearCronometro(segundosTranscurridos)}</span>
                  <span className="text-[10px] font-semibold opacity-75">/ 10:00</span>
                  {tiempoExcedido && (
                    <span className="text-[10px] font-extrabold uppercase tracking-wide ml-0.5">
                      (+10 min)
                    </span>
                  )}
                </div>

                <button
                  onClick={() => setEstudianteSeleccionado(null)}
                  className="bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold px-4 py-2.5 rounded-xl text-xs transition-colors"
                >
                  Cancelar
                </button>
                <button
                  onClick={guardarFichaEstudiante}
                  disabled={guardando}
                  className="bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold px-6 py-2.5 rounded-xl text-xs transition-colors shadow-sm"
                >
                  {guardando ? 'Preparando envío…' : 'Guardar evaluación'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}