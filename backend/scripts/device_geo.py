"""Convert @ip-location-db/dbip-country numeric CSVs into local fixed-width indexes."""
from pathlib import Path
import csv
import sys

source = Path(sys.argv[1])
for version, width in [(4, 4), (6, 16)]:
    with (source / f"dbip-country-ipv{version}-num.csv").open() as rows, (source / f"country{version}.bin").open("wb") as out:
        previous = -1
        for start, end, country in csv.reader(rows):
            assert previous < int(start) <= int(end) and len(country) == 2
            previous = int(end)
            out.write(int(start).to_bytes(width, "big") + previous.to_bytes(width, "big") + country.encode("ascii"))
