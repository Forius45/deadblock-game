# Екатеринбург

Дорожная сеть, водоёмы и контуры зданий в `ekaterinburg.json` созданы на основе данных © OpenStreetMap contributors и распространяются по [ODbL](https://www.openstreetmap.org/copyright). Координаты адаптированы к масштабу игрового мира. Лицензия на данные карты применяется отдельно от кода и 3D-моделей игры.

Исходные выгрузки от 7 декабря 2026 года доступны через API OpenStreetMap.

- [Кварталы в центре Екатеринбурга](https://api.openstreetmap.org/api/0.6/map?bbox=60.5930,56.8315,60.6175,56.8450)
- [Городской пруд](https://api.openstreetmap.org/api/0.6/relation/2277566/full)
- [Исеть](https://api.openstreetmap.org/api/0.6/relation/2277567/full)

Передайте эти три XML-файла скрипту `python src/maps/import_osm.py district.xml pond.xml river.xml` для построения офлайн-снимка.
