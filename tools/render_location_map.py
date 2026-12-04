"""Render the shared KOLVIKA basemap with Pillow.

Download OSM XML for the area and the river relation from:
https://api.openstreetmap.org/api/0.6/map?bbox=37.4900,55.7507,37.5168,55.7651
https://api.openstreetmap.org/api/0.6/relation/222973/full

Run: python3 tools/render_location_map.py area.osm river.osm
Map data © OpenStreetMap contributors, https://www.openstreetmap.org/copyright
"""

import argparse
import math
from collections import defaultdict
from pathlib import Path
from xml.etree import ElementTree as ET

from PIL import Image, ImageDraw, ImageFont

WIDTH, HEIGHT = 1200, 760
PIN_LON, PIN_LAT = 37.503286, 55.758230
LON_SPAN = 0.026
LAT_SPAN = LON_SPAN * math.cos(math.radians(PIN_LAT)) * HEIGHT / WIDTH
LAND = '#f2eee6'
WATER = '#a8c5cc'
PARK = '#d7dfca'


def tags(element):
    return {tag.get('k'): tag.get('v') for tag in element.findall('tag')}


def screen(lon, lat):
    return (WIDTH * (0.5 + (lon - PIN_LON) / LON_SPAN),
            HEIGHT * (0.5 - (lat - PIN_LAT) / LAT_SPAN))


def read_map(path):
    root = ET.parse(path).getroot()
    nodes = {node.get('id'): screen(float(node.get('lon')), float(node.get('lat')))
             for node in root.findall('node')}
    ways = {way.get('id'): ([node.get('ref') for node in way.findall('nd')], tags(way))
            for way in root.findall('way')}
    return root, nodes, ways


def rings(segments):
    remaining = list(segments)
    while remaining:
        ring = remaining.pop()
        while ring[0] != ring[-1]:
            for index, way in enumerate(remaining):
                if ring[-1] == way[0] or ring[-1] == way[-1]:
                    if ring[-1] == way[-1]:
                        way = way[::-1]
                    ring.extend(way[1:])
                    remaining.pop(index)
                    break
            else:
                raise ValueError('Open water multipolygon')
        yield ring


def on_screen(points):
    return (min(x for x, _ in points) < WIDTH and max(x for x, _ in points) > 0
            and min(y for _, y in points) < HEIGHT and max(y for _, y in points) > 0)


def label(img, font, text, center, size, angle, fill='#50483d', halo='#f9f4e9'):
    face = ImageFont.truetype(font, size)
    x0, y0, x1, y1 = face.getbbox(text, stroke_width=2)
    layer = Image.new('RGBA', (x1 - x0 + 8, y1 - y0 + 8))
    ImageDraw.Draw(layer).text((4 - x0, 4 - y0), text, font=face, fill=fill, stroke_width=2, stroke_fill=halo)
    layer = layer.rotate(angle, resample=Image.BICUBIC, expand=True)
    img.paste(layer, (round(center[0] - layer.width / 2), round(center[1] - layer.height / 2)), layer)


def main():
    parser = argparse.ArgumentParser(description='Render the local KOLVIKA map')
    parser.add_argument('area', type=Path)
    parser.add_argument('river', type=Path)
    parser.add_argument('--font', default='/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf')
    parser.add_argument('--output', type=Path, default=Path(__file__).resolve().parents[1] /
                        'landings/custom-jewelry/dist/assets/kolvika-location-map.webp')
    args = parser.parse_args()

    _, nodes, ways = read_map(args.area)
    river_root, river_nodes, river_ways = read_map(args.river)
    img = Image.new('RGB', (WIDTH, HEIGHT), LAND)
    draw = ImageDraw.Draw(img)
    water = river_root.find("relation[@id='222973']")
    for role, color in [('outer', WATER), ('inner', LAND)]:
        segments = [river_ways[m.get('ref')][0] for m in water.findall('member')
                    if m.get('type') == 'way' and m.get('role') == role]
        for ring in rings(segments):
            points = [river_nodes[point] for point in ring]
            if on_screen(points):
                draw.polygon(points, fill=color)

    layers = defaultdict(list)
    for way_id, (geometry, props) in ways.items():
        if len(geometry) < 2 or any(node not in nodes for node in geometry):
            continue
        points = [nodes[node] for node in geometry]
        if not on_screen(points):
            continue
        if geometry[0] == geometry[-1]:
            if props.get('natural') == 'wood' or props.get('leisure') == 'park' or props.get('landuse') in {'forest','grass'}:
                layers['park'].append(points)
            if 'building' in props:
                layers['building'].append((points, way_id == '30423959'))
        if props.get('tunnel') and props['tunnel'] != 'no':
            continue
        road = props.get('highway')
        if road in {'primary','secondary','tertiary','secondary_link','tertiary_link'}:
            layers['major'].append(points)
        elif road in {'residential','service','unclassified','living_street'}:
            layers['street'].append(points)
        elif road in {'footway','path','pedestrian','cycleway'}:
            layers['path'].append(points)
        if props.get('railway') == 'rail':
            layers['rail'].append(points)

    for points in layers['park']:
        draw.polygon(points, fill=PARK)
    for points, selected in layers['building']:
        draw.polygon(points, fill='#b9a17c' if selected else '#ded7ca', outline='#987c56' if selected else '#d5ccbd', width=1)
    for group, width, casing, interior in [
        ('path', 3, '#e1dace', '#fbf8f2'),
        ('street', 7, '#cfc8bc', '#fcfaf6'),
        ('major', 15, '#cbb896', '#fbf6e8'),
        ('rail', 5, '#a3998a', '#e4dfd6'),
    ]:
        for points in layers[group]:
            draw.line(points, fill=casing, width=width + 2, joint='curve')
        for points in layers[group]:
            draw.line(points, fill=interior, width=width, joint='curve')

    label(img, args.font, 'Москва-река', (830, 155), 31, -30, '#315862', WATER)
    label(img, args.font, 'Береговой проезд', (722, 620), 30, 57)
    label(img, args.font, 'Новофилёвский проезд', (533, 181), 28, 74)
    img.save(args.output, quality=89, method=6)


if __name__ == "__main__":
    main()
