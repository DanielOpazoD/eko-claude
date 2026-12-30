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

- ITV del tracto de salida de 17,4 cm, bajo el rango de 18 a 22 cm que la propia tabla citaba. Corregido: el tracto de salida pasa de 2,2 a 2,1 cm (el del corazón 3D mide entre 2,0 y 2,2) y el ITV queda en 19,1 cm con el mismo volumen sistólico de 66 ml.
- Volumen de la aurícula derecha de 32 ml/m², sobre el límite de 30 ml/m². Corregido: la aurícula derecha es algo más chica (área de 16,5 cm² en 4 cámaras, antes 18,5; largo de 5,1 cm, antes 5,5) y el volumen se mide por discos en un plano, como la guía: 23 ml/m². El volumen 3D verdadero, 27 ml/m², se muestra al lado.
- Cambio de área fraccional del VD de 67 %, alto para un corazón sano. Corregido: la pared libre se acerca menos al septo y el infundíbulo se contrae más; queda en 54 %, con fracción de eyección 3D del VD de 52 % (107 y 51 ml).
- El volumen de la aurícula izquierda también se mide ahora con el método de la guía (discos biplano, sin orejuela ni venas pulmonares): 26 ml/m², con el volumen 3D al lado. La prueba falla si discos y 3D se separan más de 20 %.
- Con frecuencia sobre 90 por minuto las ondas E y A se fusionan; la tabla lo indica y no evalúa E/A ni el tiempo de desaceleración.

Lo que se mide en la consola coincide con la tabla (`tests/mediciones.js`):

La prueba nueva mide sobre la imagen como lo haría quien usa la consola (cursor sugerido, envolvente del Doppler, bordes del modo M) y compara con el valor de la tabla, con 10 % de tolerancia. Son 19 mediciones; 18 quedan dentro y una queda declarada. Lo que encontró y se corrigió:

- Doppler pulsado del tracto de salida en 5 cámaras: el ITV medía 10,0 cm contra 19,1 de la tabla. El flujo del tracto de salida (y el del tracto de salida del VD) es ahora en tapón, con toda la luz a la misma velocidad hasta 1 cm bajo la válvula. Mide 18,4 cm en 5 cámaras y 19,5 cm en 3 cámaras.
- Doppler tisular: el volumen de muestra sugerido caía en la sangre y el trazado salía casi vacío (e′ lateral de 4,8 cm/s contra 14,3). Las velocidades del tejido se ubican ahora donde cada corte cruza el anillo mitral o tricuspídeo, y el volumen de muestra queda fijo en la base de la pared. Miden e′ septal 10,0 y lateral 13,7 cm/s (tabla 10,2 y 14,3) y S′ tricuspídeo 12,4 cm/s (tabla 12,6). Los cortes de 2 y 3 cámaras ofrecen sus propios anillos. La envolvente del Doppler tisular sigue la velocidad modal, no el borde de la banda.
- Insuficiencia tricuspídea en continuo: medía 1,88 m/s en 4 cámaras contra 2,2. El chorro vuelve por el eje de entrada del VD y el corte tiene espesor (3,5 mm a cada lado), de modo que un chorro fino que pasa junto al plano se ve entero. Mide 2,05 m/s, también en el corte enfocado en el VD.
- Modo M del VI en eje largo: el cursor «a nivel de cuerdas» quedaba a la altura del anillo en sístole y el diámetro sistólico medía 3,7 cm contra 3,1. El cursor bajó hacia la punta: mide 4,6 y 3,15 cm (tabla 4,8 y 3,1), con septum y pared posterior de 0,9 cm.
- Septum basal en sístole: en eje largo, bajo la válvula aórtica, la sangre del VD tocaba la del tracto de salida y el septum quedaba excavado, como una comunicación interventricular. Ahora siempre queda septum entre ambos. El defecto venía de versiones anteriores.
- TAPSE en modo M: el cursor pasa por el tejido del anillo y el trazado se lee: 22 mm (tabla 23). El cursor ya no se ofrece en subcostal, donde el haz es perpendicular al movimiento.

Queda declarada una diferencia: la aurícula izquierda mide 2,9 cm de adelante hacia atrás en modo M, a nivel de la raíz aórtica, y la tabla declara 3,4 cm. La aurícula del modelo es más plana que lo que corresponde a su volumen; corregirlo pide rehacer su forma, que cambia varios cortes.

Sin reverificar en su fuente:

- Rangos del tiempo de desaceleración y de relajación isovolumétrica (se conservan los de Nagueh 2016).
- Filas de Quiñones 2002 (tracto de salida, ITV, volumen sistólico, velocidades aórtica y pulmonar), y si esa recomendación tiene una versión más nueva.
- Volumen sistólico final del VI de Lang 2015 (21 a 61 ml en hombres, 14 a 42 ml en mujeres).

Página:

- Aviso de uso docente bajo el título y créditos de datos al pie.

Verificación: las imágenes de los cortes, los trazados y la interfaz se generaron fuera del navegador, con Node. No se probó en un navegador real ni lo revisó un ecocardiografista. Las vistas 2D dibujadas (las anteriores al corazón 3D) no se compararon con la tabla.

## v11 (23 de diciembre de 2026)

Versión inicial del repositorio.
