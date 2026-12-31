-- Mit használnak a MACSOK Play-ben az elmúlt 90 napban: csak darabszámok, név, cím és azonosító nélkül.
-- Csak olvas, semmit nem módosít. Futtatás: phpMyAdmin → az app adatbázisa → SQL → az egész fájl beillesztése.
-- db: ennyi; osszes: ennyiből; szazalek: ez hány százalék. Kevés adatnál csak a darabszám mond valamit.
-- COUNT(feltétel OR NULL): ahány sorra igaz a feltétel. GROUP BY 4: a negyedik oszlop (mit) szerint.
-- FORCE INDEX: nélküle friss tábláknál percekig is futhat.
SET @since = (UNIX_TIMESTAMP() - 90 * 86400) * 1000;

SELECT resz, mit, db, osszes, ROUND(100 * db / NULLIF(osszes, 0)) AS szazalek
FROM (
  WITH
  log AS (
    SELECT at, kind, location_id, user_id, JSON_VALUE(data, '$.bookingId') AS booking_id, data
    FROM play_events WHERE at >= @since
  ),
  -- Egy foglalás egy sor: mikor kérték, mi lett vele, meddig szólt, mikor jött vissza a labda.
  bookings AS (
    SELECT asked, approved, rejected, cancelled, extended, by_code, back, lost,
      LEAST(COALESCE(ended, planned), COALESCE(cut, planned), planned) AS over_at
    FROM (
      SELECT MIN(IF(kind = 'request', at, NULL)) AS asked,
        MIN(IF(kind = 'approve', at, NULL)) AS approved,
        MAX(kind = 'reject') AS rejected,
        MAX(kind = 'request_cancel') AS cancelled,
        MAX(kind = 'extend') AS extended,
        MAX(kind = 'approve' AND JSON_VALUE(data, '$.data.via') = 'code') AS by_code,
        MIN(IF(kind = 'end', at, NULL)) AS ended,
        MIN(IF(kind = 'shorten', JSON_VALUE(data, '$.data.until') + 0, NULL)) AS cut,
        MIN(IF(kind = 'approve', at, NULL)) + 60000 * SUM(IF(kind IN ('approve', 'extend'), JSON_VALUE(data, '$.data.minutes') + 0, 0)) AS planned,
        MIN(IF(kind = 'ball_back', at, NULL)) AS back,
        MAX(kind = 'ball_lost') AS lost
      FROM log
      WHERE kind IN ('request', 'approve', 'reject', 'request_cancel', 'extend', 'shorten', 'end', 'ball_back', 'ball_lost') AND booking_id IS NOT NULL
      GROUP BY booking_id
      HAVING asked IS NOT NULL
    ) one
  ),
  active AS (
    SELECT DISTINCT user_id FROM log
    WHERE kind IN ('request', 'queue_join', 'intent', 'intent_join', 'event_join', 'game_join') AND user_id IS NOT NULL
  ),
  places AS (SELECT id, data FROM play_locations WHERE NOT JSON_CONTAINS_PATH(data, 'one', '$.deletedAt')),
  -- A foglaláson belüli kis versenyek is esemény-dokumentumok, de a listában nem szerepelnek.
  events AS (
    SELECT id, data, JSON_CONTAINS_PATH(data, 'one', '$.booking') AS at_booking, JSON_VALUE(data, '$.status') AS status
    FROM play_event_docs
    WHERE starts_at >= @since AND NOT JSON_CONTAINS_PATH(data, 'one', '$.deletedAt')
  ),
  tournaments AS (
    SELECT e.at_booking, t.mode, t.status, t.players
    FROM events e, JSON_TABLE(e.data, '$.tournaments[*]' COLUMNS (
      mode VARCHAR(40) PATH '$.mode', status VARCHAR(20) PATH '$.status', players JSON PATH '$.participants')) t
  )

  -- 1. Felhasználók
  SELECT 1 AS s, 1 AS o, '1. Felhasználók' AS resz, 'minden fiók' AS mit, COUNT(*) AS db, NULL AS osszes FROM play_users
  UNION ALL SELECT 1, 2, '1. Felhasználók', 'játszott, sorban állt vagy jelentkezett az időszakban', COUNT(a.user_id), COUNT(*)
    FROM play_users u LEFT JOIN active a ON a.user_id = u.id
  UNION ALL SELECT 1, 3, '1. Felhasználók', 'új fiók az időszakban', COUNT(created_at >= @since OR NULL), COUNT(*) FROM play_users
  UNION ALL SELECT 1, 4, '1. Felhasználók', 'új fiók: Google-lel', COUNT(google_sub IS NOT NULL OR NULL), COUNT(*) FROM play_users WHERE created_at >= @since
  UNION ALL SELECT 1, 5, '1. Felhasználók', 'új fiók, Google nélkül: megerősítette a címét', COUNT(JSON_CONTAINS(data, 'true', '$.verified') OR NULL), COUNT(*)
    FROM play_users WHERE created_at >= @since AND google_sub IS NULL
  UNION ALL SELECT 1, 6, '1. Felhasználók', 'új fiók az asztal QR-kódjából, Google nélkül: egy órán belül asztalt kért', COUNT(EXISTS (
      SELECT 1 FROM play_events r FORCE INDEX (user_id) WHERE r.user_id = u.id AND r.kind = 'request' AND r.at < u.created_at + 3600000) OR NULL), COUNT(*)
    FROM play_users u WHERE created_at >= @since AND google_sub IS NULL AND JSON_VALUE(data, '$.source.kind') = 'table'
  UNION ALL SELECT 1, 7, '1. Felhasználók', CONCAT('új fiók, honnan jött: ', COALESCE(JSON_VALUE(data, '$.source.kind'), 'nem ismert')), COUNT(*), NULL
    FROM play_users WHERE created_at >= @since GROUP BY 4

  -- 2. Nyelvek
  UNION ALL SELECT 2, 1, '2. Nyelvek', CONCAT('minden fiók: ', COALESCE(JSON_VALUE(data, '$.lang'), 'nem ismert')), COUNT(*), (SELECT COUNT(*) FROM play_users)
    FROM play_users GROUP BY 4
  UNION ALL SELECT 2, 2, '2. Nyelvek', CONCAT('aki az időszakban használta: ', COALESCE(JSON_VALUE(u.data, '$.lang'), 'nem ismert')), COUNT(*), NULL
    FROM play_users u JOIN active a ON a.user_id = u.id GROUP BY 4

  -- 3. Beállítások a profilban
  UNION ALL SELECT 3, 1, '3. Profil', 'profilkép', COUNT(JSON_CONTAINS_PATH(data, 'one', '$.avatarId') OR NULL), COUNT(*) FROM play_users
  UNION ALL SELECT 3, 2, '3. Profil', 'értesítés legalább egy eszközön', COUNT(JSON_LENGTH(data, '$.pushDevices') > 0 OR NULL), COUNT(*) FROM play_users
  UNION ALL SELECT 3, 3, '3. Profil', 'nem kér értesítő levelet', COUNT(JSON_CONTAINS(data, 'true', '$.mailOff') OR NULL), COUNT(*) FROM play_users
  UNION ALL SELECT 3, 4, '3. Profil', 'elrejtette a ranglistát', COUNT(JSON_CONTAINS(data, 'true', '$.rankingHidden') OR NULL), COUNT(*) FROM play_users
  UNION ALL SELECT 3, 5, '3. Profil', CONCAT('megjelenés: ', COALESCE(JSON_VALUE(data, '$.theme'), 'nem választott')), COUNT(*), (SELECT COUNT(*) FROM play_users)
    FROM play_users GROUP BY 4

  -- 4. Foglalás
  UNION ALL SELECT 4, 1, '4. Foglalás', 'kérés', COUNT(*), NULL FROM bookings
  UNION ALL SELECT 4, 2, '4. Foglalás', 'jóváhagyva', COUNT(approved), COUNT(*) FROM bookings
  UNION ALL SELECT 4, 3, '4. Foglalás', 'elutasítva', COUNT(rejected OR NULL), COUNT(*) FROM bookings
  UNION ALL SELECT 4, 4, '4. Foglalás', 'visszavonva vagy lemondva', COUNT(approved IS NULL AND cancelled OR NULL), COUNT(*) FROM bookings
  UNION ALL SELECT 4, 5, '4. Foglalás', 'jóváhagyás nélkül lejárt', COUNT(approved IS NULL AND NOT rejected AND NOT cancelled AND asked < UNIX_TIMESTAMP() * 1000 - 3600000 OR NULL), COUNT(*) FROM bookings
  UNION ALL SELECT 4, 6, '4. Foglalás', 'jóváhagyva 2 percen belül', COUNT(approved - asked <= 120000 OR NULL), COUNT(approved) FROM bookings
  UNION ALL SELECT 4, 7, '4. Foglalás', 'jóváhagyva QR helyett a négyjegyű kóddal', COUNT(approved IS NOT NULL AND by_code OR NULL), COUNT(approved) FROM bookings
  UNION ALL SELECT 4, 8, '4. Foglalás', 'meghosszabbítva', COUNT(approved IS NOT NULL AND extended OR NULL), COUNT(approved) FROM bookings
  UNION ALL SELECT 4, 9, '4. Foglalás', 'a labda több mint 15 perccel a vége után jött vissza', COUNT(back > over_at + 900000 OR NULL), COUNT(back) FROM bookings
  UNION ALL SELECT 4, 10, '4. Foglalás', 'a labda elveszett', COUNT(lost OR NULL), COUNT(approved) FROM bookings
  UNION ALL SELECT 4, 11, '4. Foglalás', CONCAT('elutasítás oka: ', COALESCE(JSON_VALUE(data, '$.data.reason'), 'nem ismert')), COUNT(*), NULL
    FROM log WHERE kind = 'reject' GROUP BY 4

  -- 5. Várólista: a lejárt felajánlás nincs a naplóban, csak az, hogy utána asztalt kért-e.
  UNION ALL SELECT 5, 1, '5. Várólista', 'beállt a sorba', COUNT(*), NULL FROM log WHERE kind = 'queue_join'
  UNION ALL SELECT 5, 2, '5. Várólista', 'beállt, és 3 órán belül ugyanott asztalt kért', COUNT(EXISTS (
      SELECT 1 FROM play_events r FORCE INDEX (user_id) WHERE r.user_id = q.user_id AND r.kind = 'request' AND r.location_id = q.location_id AND r.at BETWEEN q.at AND q.at + 10800000) OR NULL), COUNT(*)
    FROM log q WHERE kind = 'queue_join'

  -- 6. Játékok a foglalásoknál
  UNION ALL SELECT 6, 1, '6. Játékok', 'rögzített játék', COUNT(*), NULL FROM play_games WHERE at >= @since
  UNION ALL SELECT 6, 2, '6. Játékok', 'minden rögzített játék, a kezdetektől', COUNT(*), NULL FROM play_games
  UNION ALL SELECT 6, 3, '6. Játékok', CONCAT('forma: ', JSON_VALUE(data, '$.format')), COUNT(*), NULL FROM play_games WHERE at >= @since GROUP BY 4
  UNION ALL SELECT 6, 4, '6. Játékok', CONCAT('állapot: ', JSON_VALUE(data, '$.status')), COUNT(*), NULL FROM play_games WHERE at >= @since GROUP BY 4

  -- 7. Események, a kezdésük napja szerint
  UNION ALL SELECT 7, 1, '7. Események', 'esemény', COUNT(*), NULL FROM events WHERE NOT at_booking
  UNION ALL SELECT 7, 2, '7. Események', CONCAT('állapot: ', status), COUNT(*), NULL FROM events WHERE NOT at_booking GROUP BY 4
  UNION ALL SELECT 7, 3, '7. Események', CONCAT('típus: ', JSON_VALUE(data, '$.type')), COUNT(*), NULL FROM events WHERE NOT at_booking GROUP BY 4
  UNION ALL SELECT 7, 4, '7. Események', CONCAT('csapatok: ', JSON_VALUE(data, '$.teamForm')), COUNT(*), NULL FROM events WHERE NOT at_booking GROUP BY 4
  UNION ALL SELECT 7, 5, '7. Események', 'csak meghívottaknak', COUNT(JSON_VALUE(data, '$.access') = 'invite' OR NULL), COUNT(*) FROM events WHERE NOT at_booking
  UNION ALL SELECT 7, 6, '7. Események', 'közzétett: volt rajta verseny', COUNT(JSON_LENGTH(data, '$.tournaments') > 0 OR NULL), COUNT(*)
    FROM events WHERE NOT at_booking AND status IN ('published', 'finished')
  UNION ALL SELECT 7, 7, '7. Események', 'közzétett: legalább 4 jelentkező', COUNT(JSON_LENGTH(JSON_SEARCH(data, 'all', 'registered', NULL, '$.participants[*].status')) >= 4 OR NULL), COUNT(*)
    FROM events WHERE NOT at_booking AND status IN ('published', 'finished')
  UNION ALL SELECT 7, 8, '7. Események', 'egy eredmény elég, nem kell a másik oldal', COUNT(JSON_VALUE(data, '$.resultConfirm') = 'single' OR NULL), COUNT(*) FROM events WHERE NOT at_booking
  UNION ALL SELECT 7, 9, '7. Események', 'volt pénzfeldobás', COUNT(JSON_LENGTH(data, '$.matchTosses') > 0 OR NULL), COUNT(*) FROM events WHERE NOT at_booking
  UNION ALL SELECT 7, 10, '7. Események', 'meccseredmény', COUNT(*), NULL FROM log WHERE kind = 'match_result'
  UNION ALL SELECT 7, 11, '7. Események', 'meccseredmény: a szervező írta be', COUNT(JSON_CONTAINS(data, 'true', '$.data.staff') OR NULL), COUNT(*) FROM log WHERE kind = 'match_result'

  -- 8. Versenyek
  UNION ALL SELECT 8, 1, '8. Versenyek', 'eseményen', COUNT(*), NULL FROM tournaments WHERE NOT at_booking
  UNION ALL SELECT 8, 2, '8. Versenyek', 'foglaláson belül', COUNT(*), NULL FROM tournaments WHERE at_booking
  UNION ALL SELECT 8, 3, '8. Versenyek', 'végigjátszva', COUNT(status = 'finished' OR NULL), COUNT(*) FROM tournaments
  UNION ALL SELECT 8, 4, '8. Versenyek', CONCAT('lebonyolítás: ', mode), COUNT(*), NULL FROM tournaments GROUP BY 4
  UNION ALL SELECT 8, 5, '8. Versenyek', CONCAT('résztvevő (játékos vagy csapat): ', CASE WHEN JSON_LENGTH(players) <= 4 THEN 'legfeljebb 4'
      WHEN JSON_LENGTH(players) <= 8 THEN '5–8' WHEN JSON_LENGTH(players) <= 16 THEN '9–16' ELSE 'több mint 16' END), COUNT(*), NULL FROM tournaments GROUP BY 4

  -- 9. Helyszínek
  UNION ALL SELECT 9, 1, '9. Helyszínek', 'helyszín', COUNT(*), NULL FROM places
  UNION ALL SELECT 9, 2, '9. Helyszínek', 'nyilvános', COUNT(JSON_CONTAINS(data, 'true', '$.public') OR NULL), COUNT(*) FROM places
  UNION ALL SELECT 9, 3, '9. Helyszínek', 'felhasználó hozta létre', COUNT(JSON_CONTAINS_PATH(data, 'one', '$.createdBy') OR NULL), COUNT(*) FROM places
  UNION ALL SELECT 9, 4, '9. Helyszínek', 'volt rajta jóváhagyott foglalás', (SELECT COUNT(DISTINCT location_id) FROM log WHERE kind = 'approve'), COUNT(*) FROM places
  UNION ALL SELECT 9, 5, '9. Helyszínek', 'asztal', SUM(JSON_LENGTH(data, '$.tables')), NULL FROM places

  -- 10. A helyszínen ki- és bekapcsolható funkciók (shared/location/features.ts): használat
  UNION ALL SELECT 10, 1, '10. Funkciók használata', 'usage (kihasználtság): nem mérhető, a megnyitását nem jegyezzük', NULL, NULL
  UNION ALL SELECT 10, 2, '10. Funkciók használata', 'log (napló): nem mérhető, a megnyitását nem jegyezzük', NULL, NULL
  UNION ALL SELECT 10, 3, '10. Funkciók használata', 'ranking: felhasználó, aki kérte, hogy rajta legyen', COUNT(JSON_CONTAINS_PATH(data, 'one', '$.rankingAt') OR NULL), COUNT(*) FROM play_users
  UNION ALL SELECT 10, 4, '10. Funkciók használata', 'hours: helyszín nyitvatartással', COUNT(JSON_CONTAINS_PATH(data, 'one', '$.hours') OR NULL), COUNT(*) FROM places
  UNION ALL SELECT 10, 5, '10. Funkciók használata', 'hoursExceptions: helyszín eltérő nappal', COUNT(JSON_LENGTH(data, '$.hoursExceptions') > 0 OR NULL), COUNT(*) FROM places
  UNION ALL SELECT 10, 6, '10. Funkciók használata', 'reports: hibabejelentés', COUNT(*), NULL FROM log WHERE kind = 'report'
  UNION ALL SELECT 10, 7, '10. Funkciók használata', 'faultPhoto: hibabejelentés fényképpel', COUNT(JSON_CONTAINS_PATH(data, 'one', '$.data.imageId') OR NULL), COUNT(*) FROM log WHERE kind = 'report'
  UNION ALL SELECT 10, 8, '10. Funkciók használata', 'intents: „megyek” terv', COUNT(*), NULL FROM log WHERE kind = 'intent'
  UNION ALL SELECT 10, 9, '10. Funkciók használata', 'intents: csatlakozás más tervéhez', COUNT(*), NULL FROM log WHERE kind = 'intent_join'
  UNION ALL SELECT 10, 10, '10. Funkciók használata', 'events: jelentkezés eseményre', COUNT(*), NULL FROM log WHERE kind = 'event_join'
  UNION ALL SELECT 10, 11, '10. Funkciók használata', 'photos: helyszín saját képpel', COUNT(JSON_LENGTH(data, '$.photos') > 0 OR NULL), COUNT(*) FROM places
  UNION ALL SELECT 10, 12, '10. Funkciók használata', 'staff: pultos vagy helyi admin', COUNT(JSON_LENGTH(data, '$.barOf') > 0 OR JSON_LENGTH(data, '$.managerOf') > 0 OR NULL), COUNT(*) FROM play_users
  UNION ALL SELECT 10, 13, '10. Funkciók használata', 'rules: helyszín az alaptól eltérő időkorlátokkal', COUNT(NOT (
      JSON_VALUE(data, '$.settings.extendWindowMin') = 10 AND JSON_VALUE(data, '$.settings.maxTotalMin') = 120 AND JSON_VALUE(data, '$.settings.offerMin') = 3
      AND JSON_VALUE(data, '$.settings.queueTtlMin') = 60 AND JSON_VALUE(data, '$.settings.ballGraceMin') = 15 AND JSON_VALUE(data, '$.settings.confirmMin') = 10) OR NULL), COUNT(*) FROM places
  UNION ALL SELECT 10, 14, '10. Funkciók használata', 'guests: kitiltás egy helyszínről', COUNT(*), NULL FROM log WHERE kind = 'loc_ban'

  -- 11. Ugyanezek: hány helyszín kapcsolta át. Alapból a ranglista ki van kapcsolva, a többi be.
  UNION ALL SELECT 11, 1, '11. Átkapcsolt funkciók', CONCAT(f.name, IF(JSON_VALUE(p.data, CONCAT('$.features.', f.name)) IN ('1', 'true'), ': bekapcsolta', ': kikapcsolta')), COUNT(*), (SELECT COUNT(*) FROM places)
    FROM places p JOIN JSON_TABLE('["usage","ranking","hoursExceptions","faultPhoto","intents","events","reports","photos","staff","hours","rules","guests","log"]',
      '$[*]' COLUMNS (name VARCHAR(40) PATH '$')) f ON JSON_CONTAINS_PATH(p.data, 'one', CONCAT('$.features.', f.name))
    GROUP BY 4

  -- 12. Minden, amit a napló feljegyez
  UNION ALL SELECT 12, 1, '12. Napló', 'minden sor', COUNT(*), NULL FROM log
  UNION ALL SELECT 12, 2, '12. Napló', kind, COUNT(*), NULL FROM log GROUP BY kind
  UNION ALL SELECT 12, 3, '12. Napló', CONCAT('visszajelzés: ', JSON_VALUE(data, '$.kind')), COUNT(*), NULL FROM play_feedback WHERE created_at >= @since GROUP BY 4
) summary
ORDER BY s, o, db DESC, mit
LIMIT 1000;
