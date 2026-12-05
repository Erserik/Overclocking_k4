"""Склад, заказы, журнал движений.

Три числа по товару: на складе (`on_hand`), в резерве (`reserved`), доступно = на складе − в резерве.
Резерв хранится счётчиком у товара и одновременно выводится из строк активных заказов — `services.check()`
сверяет, что они равны (требование кейса: «сверьте итоговый резерв каждого SKU с суммой активных резервов»).
"""
from django.db import models


class Product(models.Model):
    sku = models.CharField('SKU', primary_key=True, max_length=20)
    name = models.CharField('Наименование', max_length=120)
    price = models.PositiveIntegerField('Цена, тг')
    on_hand = models.IntegerField('На складе', default=0)
    reserved = models.IntegerField('В резерве', default=0)
    position = models.PositiveIntegerField('Порядок', default=0)   # как в таблице кейса: N1, P1, F1

    class Meta:
        ordering = ['position', 'sku']

    @property
    def available(self):
        return self.on_hand - self.reserved

    def __str__(self):
        return self.sku


class SeedRow(models.Model):
    """Исходные данные склада, изменённые жюри: свои товары, количество, цена. Пусто — таблица кейса из seed.json.
    «Чистый склад» начинает с них (`services.seed_rows`)."""
    sku = models.CharField('SKU', primary_key=True, max_length=20)
    name = models.CharField('Наименование', max_length=120)
    price = models.PositiveIntegerField('Цена, тг')
    on_hand = models.PositiveIntegerField('На складе')
    position = models.PositiveIntegerField('Порядок', default=0)

    class Meta:
        ordering = ['position', 'sku']


class Order(models.Model):
    RESERVED, PARTIAL, ISSUED, CANCELLED = 'reserved', 'partially_issued', 'issued', 'cancelled'
    STATUS_CHOICES = [(RESERVED, 'В резерве'), (PARTIAL, 'Частично выдан'), (ISSUED, 'Выдан'),
                      (CANCELLED, 'Отменён')]
    ACTIVE = (RESERVED, PARTIAL)

    number = models.CharField('Номер', max_length=20, unique=True)
    status = models.CharField('Статус', max_length=20, choices=STATUS_CHOICES, default=RESERVED)
    # Ключ запроса подтверждения: повтор с тем же ключом возвращает этот же заказ, склад не меняется.
    key = models.CharField('Ключ запроса', max_length=80, unique=True, null=True, blank=True)
    request_hash = models.CharField('Состав запроса (хеш)', max_length=64, blank=True, default='')
    session = models.CharField('Сеанс', max_length=60, blank=True, default='')
    total = models.PositiveIntegerField('Сумма, тг', default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-id']

    @property
    def is_active(self):
        return self.status in self.ACTIVE

    def __str__(self):
        return self.number


class OrderLine(models.Model):
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name='lines')
    product = models.ForeignKey(Product, on_delete=models.PROTECT, related_name='order_lines')
    price = models.PositiveIntegerField('Цена на момент заказа, тг')
    ordered = models.PositiveIntegerField('Заказано')
    issued = models.PositiveIntegerField('Выдано', default=0)

    class Meta:
        ordering = ['id']
        constraints = [models.UniqueConstraint(fields=['order', 'product'], name='uniq_line_sku')]

    @property
    def remaining(self):
        """Ещё не выдано — столько стоит в резерве, пока заказ активен."""
        return self.ordered - self.issued

    @property
    def reserved(self):
        return self.remaining if self.order.is_active else 0


class Operation(models.Model):
    """Применённая операция над заказом (выдача, отмена) с ключом: повтор того же ключа склад не меняет."""
    ISSUE, CANCEL = 'issue', 'cancel'
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name='operations')
    kind = models.CharField(max_length=10, choices=[(ISSUE, 'Выдача'), (CANCEL, 'Отмена')])
    op_key = models.CharField(max_length=80)
    request_hash = models.CharField(max_length=64, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['order', 'kind', 'op_key'], name='uniq_op_key')]


class Movement(models.Model):
    """Журнал: каждая операция — строка на каждый SKU с изменением и остатками ПОСЛЕ неё."""
    RESERVE, ISSUE, CANCEL, REJECT, RESET = 'reserve', 'issue', 'cancel', 'reject', 'reset'
    OP_CHOICES = [(RESERVE, 'Резерв'), (ISSUE, 'Выдача'), (CANCEL, 'Отмена'), (REJECT, 'Отказ: дефицит'),
                  (RESET, 'Чистый склад')]

    at = models.DateTimeField(auto_now_add=True)
    order = models.ForeignKey(Order, null=True, blank=True, on_delete=models.CASCADE, related_name='movements')
    op = models.CharField(max_length=10, choices=OP_CHOICES)
    op_key = models.CharField(max_length=80, blank=True, default='')
    session = models.CharField(max_length=60, blank=True, default='')
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name='movements')
    d_on_hand = models.IntegerField(default=0)
    d_reserved = models.IntegerField(default=0)
    on_hand_after = models.IntegerField()
    reserved_after = models.IntegerField()
    note = models.CharField(max_length=200, blank=True, default='')

    class Meta:
        ordering = ['-id']
