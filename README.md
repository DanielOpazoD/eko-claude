# Simulador ecocardiográfico (corazón sano)

Simulador web de ecocardiografía transtorácica de un corazón adulto sano. La imagen en modo B, M y Doppler se calcula en el navegador a partir de un modelo 3D del corazón que late; no son videos.

Abrir `index.html` en un navegador. No necesita servidor ni instalación.

## Archivos

- `anat.js`: anatomía real en fin de diástole (corazón promedio de tomografía, grilla de 1,25 mm).
- `model4d.js`: corazón 3D que late (movimiento, válvulas y flujos sobre la anatomía de `anat.js`) y cortes por vista.
- `ref.js`: paciente simulado y rangos de referencia de las guías; alimenta la tabla de la página y la prueba.
- `engine.js`: formación de la imagen (speckle, haz, atenuación).
- `phys.js`: ciclo cardíaco y respiración.
- `views.js`: vistas dibujadas en 2D.
- `seg.js`: segmentación automática y comparación con el modelo.
- `app.js`: interfaz.
- `hcdata.js`, `real/`: tiempos y registros de HeartCycle.
- `camus/`: muestra del paciente 1 de CAMUS.
- `tests/rangos.js`: prueba de rangos y de cortes. `tests/areas.json`: áreas de referencia por corte.
- `tests/mediciones.js`: prueba de mediciones sobre la imagen.
- `tests/vistas.js`: prueba por vista a lo largo del ciclo. `tests/estable.js`: estabilidad del motor de imagen.
- `CHANGELOG.md`: cambios por versión.

## Paciente simulado y referencias

El paciente se declara en la primera línea de `ref.js` (por defecto, hombre de 40 años, 175 cm y 72 kg). Los rangos que dependen del sexo o de la edad se eligen solos. Referencias: Lang 2015 (cámaras), Mukherjee 2025 (corazón derecho) y Nagueh 2025 (función diastólica).

## Prueba

Con Node 18 o posterior, sin instalar nada:

    node tests/rangos.js
    node tests/mediciones.js

Comprueba que cada valor del modelo esté dentro de su rango entre 48 y 110 latidos por minuto, que cada corte del corazón 3D muestre sus estructuras y que las áreas por corte no hayan cambiado. Las desviaciones conocidas se listan como aviso. Después de cambiar la anatomía a propósito, `node tests/rangos.js --guardar` vuelve a escribir las áreas de referencia.

La segunda mide sobre la imagen como en la consola (Doppler pulsado, continuo y tisular en el cursor sugerido, y modo M) y falla si una medición se aleja más de 10 % del valor de la tabla. `node tests/mediciones.js --fc=80` la repite a otra frecuencia. En GitHub, `.github/workflows/pruebas.yml` corre ambas pruebas en cada cambio.

## Datos y licencias

- HeartCycle (PhysioNet, doi:10.13026/z865-eb23), licencia ODC-By.
- CAMUS (Leclerc et al., IEEE TMI 2019), licencia CC BY-NC-SA 4.0: uso no comercial, con atribución y misma licencia.
- Forma del corazón 3D (`anat.js`): malla promedio de Rodero C, Strocchi M, Marciniak M, Longobardi S, Whitaker J, O'Neill MD, Gillette K, Augustin C, Plank G, Vigmond EJ, Lamata P, Niederer SA. Virtual cohort of extreme and average four-chamber heart meshes from statistical shape model. Zenodo, 2021, doi:10.5281/zenodo.4593739, licencia CC BY 4.0. Artículo: PLOS Comput Biol 2021;17(4):e1008851, doi:10.1371/journal.pcbi.1008851. Modificada: remuestreada en una grilla de 1,25 mm y ajustada a los rangos de las guías de ecocardiografía (grosor del tabique, ancho del VD, alto y ancho de las aurículas).

Uso docente. No es un dispositivo médico.
