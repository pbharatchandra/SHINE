from django.db.models.signals import post_delete, post_save
from django.dispatch import receiver

from products.models import Product
from .models import Review


def recalculate_product_rating(product_id):
    if not product_id:
        return
    product = Product.objects.filter(pk=product_id).first()
    if not product:
        return
    ratings = list(Review.objects.filter(product_id=product_id).values_list("rating", flat=True))
    count = len(ratings)
    avg = round(sum(ratings) / count, 1) if count > 0 else 0
    Product.objects.filter(pk=product_id).update(reviews_count=count, rating=avg)


@receiver(post_save, sender=Review)
def review_saved_handler(sender, instance, **kwargs):
    recalculate_product_rating(instance.product_id)


@receiver(post_delete, sender=Review)
def review_deleted_handler(sender, instance, **kwargs):
    recalculate_product_rating(instance.product_id)
