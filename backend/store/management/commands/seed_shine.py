from django.core.management.base import BaseCommand
from store.models import Category, Brand, Product, Coupon, CustomerProfile


class Command(BaseCommand):
    help = "Seed initial SHINE categories, coupons, demo accounts, and fashion products into PostgreSQL"

    def handle(self, *args, **options):
        cats = {}
        for name in ["Women", "Men", "Footwear", "Jewellery", "Accessories"]:
            c, _ = Category.objects.get_or_create(slug=name.lower(), defaults={"name": name})
            cats[name] = c

        CustomerProfile.objects.get_or_create(
            phone="9777765428",
            role="customer",
            defaults={"first_name": "Bharat", "screen_name": "Bharat", "wallet_balance": 450},
        )
        CustomerProfile.objects.get_or_create(
            phone="9876543210",
            role="seller",
            defaults={"first_name": "SHINE", "screen_name": "SHINE Official Seller", "store_name": "SHINE Atelier Storefront"},
        )

        coupons = [
            ("SGZ2112", "Flat 25% Off Sitewide", 25, 499, 1000),
            ("SHINE10", "Extra 10% Off First Order", 10, 299, 500),
            ("NEWDROP15", "15% Off New Arrivals", 15, 799, 750),
        ]
        for code, label, pct, min_val, max_disc in coupons:
            Coupon.objects.get_or_create(
                code=code,
                defaults={"label": label, "discount_percent": pct, "min_cart_value": min_val, "max_discount": max_disc},
            )

        products = [
            ("443338572_silver", "SHINE Women Abstract Cut Out Open Ring", "SHINE", "Jewellery", "Rings", "Women", 199, 399, 28, True, ["Silver", "Gold"], ["ONE SIZE"]),
            ("SHN-WD-9012", "SHINE Women Full Length Light Wash Wide Leg Jeans", "SHINE Denim", "Women", "Jeans", "Women", 949, 1599, 19, True, ["Light Blue", "Mid Blue"], ["XS", "S", "M", "L", "XL"]),
            ("SHN-MH-4401", "SHINE Men Punk Oversized Fit Full Sleeve Graphic Hoodie", "SHINE Street", "Men", "Hoodies", "Men", 899, 1499, 14, True, ["Black", "Charcoal"], ["S", "M", "L", "XL", "XXL"]),
            ("SHN-FW-7710", "SHINE Women Horsebit Detail Chunky Platform Loafers", "SHINE Studio", "Footwear", "Loafers", "Women", 799, 1499, 11, True, ["Black"], ["UK 4", "UK 5", "UK 6", "UK 7", "UK 8"]),
            ("SHN-WD-5520", "SHINE Women Charcoal Satin Lace Trim Slip Dress", "SHINE Atelier", "Women", "Dresses", "Women", 1199, 2199, 9, True, ["Charcoal", "Ivory"], ["XS", "S", "M", "L"]),
        ]
        for bname in ["SHINE", "SHINE Atelier", "SHINE Denim", "SHINE Essentials", "SHINE Street", "SHINE Studio"]:
            Brand.objects.get_or_create(name=bname)

        for sku, name, brand, cat_name, sub, gender, price, mrp, stock, trending, colors, sizes in products:
            Product.objects.get_or_create(
                sku=sku,
                defaults={
                    "name": name,
                    "brand": brand,
                    "category": cats[cat_name],
                    "subcategory": sub,
                    "gender": gender,
                    "price": price,
                    "mrp": mrp,
                    "stock_count": stock,
                    "trending": trending,
                    "colors": colors,
                    "sizes": sizes,
                },
            )

        self.stdout.write(self.style.SUCCESS("Seeded SHINE PostgreSQL database successfully!"))
