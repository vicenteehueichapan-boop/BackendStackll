-- Up Migration

-- Módulos del EFT: mapa de entrega, seguimiento del repartidor y reportes.
-- Las coordenadas son de referencia (centro aproximado de cada zona) y nunca de una persona real.

ALTER TABLE zona_despacho
  ADD COLUMN lat numeric(9,6) CHECK (lat BETWEEN -90 AND 90),
  ADD COLUMN lng numeric(9,6) CHECK (lng BETWEEN -180 AND 180);

UPDATE zona_despacho SET lat = -36.606600, lng = -72.103400 WHERE id = 'centro';
UPDATE zona_despacho SET lat = -36.612000, lng = -72.082000 WHERE id = 'oriente';
UPDATE zona_despacho SET lat = -36.698000, lng = -71.893000 WHERE id = 'rural';
UPDATE zona_despacho SET lat = -36.742000, lng = -72.301000 WHERE id = 'sur';
UPDATE zona_despacho SET lat = -36.594000, lng = -72.116000 WHERE id = 'comercial';

-- Punto de entrega elegido por el cliente y última ubicación informada por el repartidor.
ALTER TABLE pedido
  ADD COLUMN destino_lat numeric(9,6) CHECK (destino_lat BETWEEN -90 AND 90),
  ADD COLUMN destino_lng numeric(9,6) CHECK (destino_lng BETWEEN -180 AND 180),
  ADD COLUMN ubicacion_lat numeric(9,6) CHECK (ubicacion_lat BETWEEN -90 AND 90),
  ADD COLUMN ubicacion_lng numeric(9,6) CHECK (ubicacion_lng BETWEEN -180 AND 180),
  ADD COLUMN ubicacion_en timestamptz,
  ADD CONSTRAINT pedido_destino_completo CHECK ((destino_lat IS NULL) = (destino_lng IS NULL)),
  -- La ubicación del repartidor existe completa o no existe, y solo desde que sale a reparto.
  ADD CONSTRAINT pedido_ubicacion_completa CHECK (
    (ubicacion_lat IS NULL) = (ubicacion_lng IS NULL) AND (ubicacion_lat IS NULL) = (ubicacion_en IS NULL)),
  ADD CONSTRAINT pedido_ubicacion_en_reparto CHECK (ubicacion_lat IS NULL OR estado IN ('en_camino', 'entregado'));

-- Los reportes de cobros consultan por fecha de entrega.
CREATE INDEX pedido_cobrado_en_idx ON pedido (cobrado_en) WHERE cobrado_en IS NOT NULL;

-- Down Migration

DROP INDEX pedido_cobrado_en_idx;
ALTER TABLE pedido
  DROP CONSTRAINT pedido_ubicacion_en_reparto,
  DROP CONSTRAINT pedido_ubicacion_completa,
  DROP CONSTRAINT pedido_destino_completo,
  DROP COLUMN ubicacion_en,
  DROP COLUMN ubicacion_lng,
  DROP COLUMN ubicacion_lat,
  DROP COLUMN destino_lng,
  DROP COLUMN destino_lat;
ALTER TABLE zona_despacho DROP COLUMN lng, DROP COLUMN lat;
