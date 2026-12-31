# Cambios

## v13 (31 de diciembre de 2026, en la rama `v13`)

Anatomía real:

- La forma del corazón 3D sale del corazón promedio de una cohorte de 20 corazones sanos reconstruidos por tomografía (Rodero et al., Zenodo, doi:10.5281/zenodo.4593739, licencia CC BY 4.0), en fin de diástole. Antes se dibujaba con fórmulas.
- `anat.js` trae esa forma remuestreada en una grilla de 1,25 mm. `model4d.js` la deforma en el tiempo: descenso de la base, engrosamiento y acortamiento radial del VI, estrechamiento del VD y cambio de tamaño de las aurículas.
- Se conservan del modelo anterior los velos, las cuerdas, los flujos Doppler, el hígado, la cava y las venas hepáticas. La tomografía no trae velos ni movimiento.

Ajustes a la forma de la tomografía, para que las mediciones queden en los rangos de las guías de ecocardiografía:

- Tabique: grosor de la tabla (0,9 cm).
- VD: 24 % más angosto y con el fondo del ápex ocupado por trabéculas, como se ve en la ecografía. Sin el ajuste, el diámetro basal medía 4,8 cm y la cavidad llegaba casi tan abajo como la del VI. Queda en 3,8 cm de diámetro basal y 6,5 cm de largo.
- Aurículas: 14 % más bajas; la izquierda 12 % más angosta de lado a lado y la derecha 15 % más angosta. Sin el ajuste, el volumen de AI indexado era de 44 ml/m² y el área de AD de 23,9 cm².
- Con los ajustes, las 25 filas con rango quedan dentro entre 48 y 110 latidos por minuto. Con rangos de mujer quedarían fuera los volúmenes del VI.

Planos y cursores:

- El apical de 4 cámaras se inclina hacia la vena pulmonar inferior izquierda real.
- El paraesternal largo se abre 22° y sube hacia la base: el ápex queda fuera del sector y la aorta sale casi horizontal.
- Los papilares se ubican entre los planos apicales (346° y 231° alrededor del eje del VI) y son algo más delgados: ya no cruzan los cortes de 2, 3, 4 y 5 cámaras. En el subcostal de 4 cámaras no se dibujan.
- El cursor de Doppler continuo de la tricúspide queda fijo en el espacio, en la posición del anillo a media sístole.
- El cursor de Doppler pulsado de vena pulmonar se pone sobre la vena que quede en el plano.

Pruebas:

- Límites de `tests/vistas.js` y `tests/rangos.js` adaptados a la anatomía real, cada uno con su comentario: escalón VD-AD junto al anillo, tracto de salida (1,5 cm en la tomografía), seno coronario, tronco pulmonar corto y volumen de AD por discos frente al volumen 3D.
- `tests/areas.json` regenerado.
- Las 19 mediciones sobre la imagen quedan a menos de 10 % de la tabla a 55, 68 y 95 latidos por minuto.

Lo que no cambia y sigue siendo modelado: velos, papilares en movimiento y contracción. El tronco pulmonar se ve corto en el eje corto de grandes vasos.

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
