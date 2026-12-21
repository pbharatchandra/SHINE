from rest_framework import serializers
from .models import Brand, Category, InventoryLog, Product


class CategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = "__all__"


class BrandSerializer(serializers.ModelSerializer):
    class Meta:
        model = Brand
        fields = "__all__"


class ProductSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source="category.name", read_only=True)

    class Meta:
        model = Product
        fields = "__all__"


class InventoryLogSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source="product.name", read_only=True)
    sku = serializers.CharField(source="product.sku", read_only=True)

    class Meta:
        model = InventoryLog
        fields = "__all__"


def serialize_category(cat: Category):
    return {
        "id": str(cat.id),
        "name": cat.name,
        "slug": cat.name or cat.slug,
        "image": cat.image_url,
        "imageUrl": cat.image_url,
        "groups": [],
    }


def serialize_product(p: Product):
    return {
        "id": str(p.id),
        "sku": p.sku,
        "name": p.name,
        "brand": p.brand,
        "category": p.category.name if p.category else "",
        "subcategory": p.subcategory,
        "gender": p.gender,
        "description": p.description,
        "price": float(p.price),
        "mrp": float(p.mrp),
        "discount": int(p.discount_percent or 0),
        "rating": float(p.rating or 0),
        "reviewsCount": int(p.reviews_count or 0),
        "stockCount": int(p.stock_count or 0),
        "colors": p.colors or [],
        "selectedColorDefault": p.selected_color_default or (p.colors[0] if p.colors else ""),
        "colorVariants": p.color_variants or [],
        "sizes": p.sizes or [],
        "images": p.images or [],
        "previewMediaUrl": p.preview_media_url or "",
        "previewMediaType": p.preview_media_type or "",
        "occasion": p.occasion,
        "fit": p.fit,
        "material": p.material,
        "usp": p.usp,
        "tags": p.tags or [],
        "trending": bool(p.trending),
        "isNew": bool(p.is_new),
        "origin": p.origin,
        "soldBy": p.sold_by,
        "createdAt": p.created_at.isoformat() if p.created_at else None,
        "updatedAt": p.updated_at.isoformat() if p.updated_at else None,
    }


def serialize_inventory_log(log: InventoryLog):
    return {
        "id": str(log.id),
        "productId": str(log.product_id),
        "productName": log.product.name if log.product else "",
        "sku": log.product.sku if log.product else "",
        "action": log.action,
        "delta": int(log.delta),
        "previousStock": int(log.previous_stock),
        "newStock": int(log.new_stock),
        "orderRef": log.order_ref or None,
        "note": log.note or "",
        "createdAt": log.created_at.isoformat() if log.created_at else None,
    }
