"""Завести логин для входа на сайт или сменить ему пароль (04.12.2026).

    python manage.py setlogin <логин>              — пароль спросит дважды (в git и в историю shell не попадает)
    printf '%s\n' "$PASS" | python manage.py setlogin <логин>   — пароль из stdin (скрипты, стенд)
"""
import getpass
import sys

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError


class Command(BaseCommand):
    help = 'Завести логин для входа на сайт или сменить ему пароль'

    def add_arguments(self, parser):
        parser.add_argument('username')

    def handle(self, username, **opts):
        if sys.stdin.isatty():
            password = getpass.getpass('Пароль: ')
            if password != getpass.getpass('Ещё раз: '):
                raise CommandError('Пароли не совпали')
        else:
            password = sys.stdin.readline().rstrip('\n')
        if len(password) < 8:
            raise CommandError('Пароль — не короче 8 символов')
        user, created = get_user_model().objects.get_or_create(username=username.strip())
        user.is_active = True
        user.set_password(password)
        user.save()
        self.stdout.write(f'{"Заведён" if created else "Пароль сменён"}: {user.username}')
