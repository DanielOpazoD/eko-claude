# Cambios

## v12 (30 de diciembre de 2026, en la rama `v12`)

Cortes nuevos del corazón 3D, sin anatomía nueva:

- Apical de 4 cámaras enfocado en el VD.
- Apical de 4 cámaras con angulación posterior (seno coronario).
- Paraesternal del tracto de entrada del VD, con foco en la tricúspide.
- Eje corto de grandes vasos con foco en la válvula pulmonar.
- Subcostal de venas hepáticas.

El eje corto de grandes vasos con foco en la tricúspide no se pudo obtener como corte transversal: en este modelo el anillo tricuspídeo sale del plano durante parte del ciclo. Lo reemplaza el corte de entrada del VD. En ese corte el chorro tricuspídeo queda a unos 55° del haz, así que el Doppler continuo lo subestima.

Anatomía:

- La vena hepática se reubicó por delante y a la derecha de la cava inferior. Antes corría por detrás, con flujo hacia el transductor. En los 11 cortes anteriores, el área de cada estructura cambia a lo más 0,3 cm² (el hígado en el corte de la cava).

Referencias y tabla de valores:

- Paciente simulado declarado en `ref.js`: hombre de 40 años, 175 cm, 72 kg. Es un valor por defecto y se cambia en una línea.
- Corazón derecho: Mukherjee 2025 reemplaza a Rudski 2010. Función diastólica: Nagueh 2025 reemplaza a Nagueh 2016, con e′ según edad.
- La fracción de eyección y los volúmenes del VI se miden por Simpson biplano en el corazón 3D. Se retiró la fórmula de Teichholz.
- Filas nuevas: volúmenes del VI, volumen indexado de AI y AD, área de AD, diámetros basal y medio del VD, cambio de área fraccional del VD.
- La tabla marca cada fila como en rango o fuera de rango.

Prueba automática (`tests/rangos.js`) y lo que encontró:

- ITV del tracto de salida de 17,4 cm, bajo el rango de 18 a 22 cm que la propia tabla citaba. Sale de un volumen sistólico de 66 ml con un tracto de salida de 2,2 cm. Sin corregir.
- Volumen de la aurícula derecha de 32 ml/m² como volumen 3D, sobre el límite de 30 ml/m² que la guía define para el método de discos en un plano. Sin corregir.
- Cambio de área fraccional del VD de 67 %: cumple la guía (más de 35 %), pero es alto para un corazón sano. Sin corregir.
- Con frecuencia sobre 90 por minuto las ondas E y A se fusionan; la tabla lo indica y no evalúa E/A ni el tiempo de desaceleración.

Sin reverificar en su fuente:

- Rangos del tiempo de desaceleración y de relajación isovolumétrica (se conservan los de Nagueh 2016).
- Filas de Quiñones 2002 (tracto de salida, ITV, volumen sistólico, velocidades aórtica y pulmonar), y si esa recomendación tiene una versión más nueva.
- Volumen sistólico final del VI de Lang 2015 (21 a 61 ml en hombres, 14 a 42 ml en mujeres).

Página:

- Aviso de uso docente bajo el título y créditos de datos al pie.

Verificación: las imágenes de los cortes nuevos y la interfaz se generaron fuera del navegador, con Node. No se probó en un navegador real ni lo revisó un ecocardiografista.

## v11 (23 de diciembre de 2026)

Versión inicial del repositorio.
