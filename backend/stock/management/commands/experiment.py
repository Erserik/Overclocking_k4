"""python manage.py experiment — 12 прогонов × режимы A/B/C на ОТДЕЛЬНОЙ базе experiment/lab.sqlite3.

Рабочую базу не трогаем: прогоны чистят склад перед каждым запуском. Результаты — experiment/results.{json,csv,md}.
"""
from django.conf import settings
from django.core.management import BaseCommand, call_command
from django.db import connections

from stock import experiment


class Command(BaseCommand):
    help = 'Сравнительный эксперимент A/B/C (12 прогонов на режим) с эталоном'

    def handle(self, *args, **opts):
        lab = settings.EXPERIMENT_DIR / 'lab.sqlite3'
        settings.EXPERIMENT_DIR.mkdir(parents=True, exist_ok=True)
        for suffix in ('', '-wal', '-shm'):
            p = lab.with_name(lab.name + suffix)
            if p.exists():
                p.unlink()
        conf = connections.settings['default']
        main_db = conf['NAME']
        connections['default'].close()
        conf['NAME'] = str(lab)
        try:
            call_command('migrate', verbosity=0)
            data = experiment.run_all(write=True)
        finally:
            connections.close_all()
            conf['NAME'] = main_db
        for s in data['summary']:
            self.stdout.write(f'Режим {s["mode"]}: верных {s["correct"]}/{s["runs"]}, макс. дефицит {s["max_deficit"]}, '
                              f'повторных применений {s["duplicates"]}, {s["time_ms"]} мс')
        self.stdout.write(f'Файлы: {settings.EXPERIMENT_DIR}/results.md, results.csv, results.json')
