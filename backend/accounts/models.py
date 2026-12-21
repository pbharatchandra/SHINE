from django.contrib.auth.hashers import check_password as django_check_password
from django.contrib.auth.hashers import make_password as django_make_password
from django.db import models


class CustomerProfile(models.Model):
    ROLE_CHOICES = [("customer", "Customer"), ("seller", "Seller")]

    role = models.CharField(max_length=16, choices=ROLE_CHOICES, default="customer")
    email = models.EmailField(unique=True)
    password = models.CharField(max_length=128, blank=True, default="")
    phone = models.CharField(max_length=20, blank=True, default="")
    first_name = models.CharField(max_length=80, blank=True, default="")
    last_name = models.CharField(max_length=80, blank=True, default="")
    screen_name = models.CharField(max_length=80, blank=True, default="")
    store_name = models.CharField(max_length=120, blank=True, default="")
    gender = models.CharField(max_length=16, blank=True, default="Female")
    dob = models.DateField(null=True, blank=True)
    wallet_balance = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    is_active = models.BooleanField(default=True)
    tokens_valid_after = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def set_password(self, raw_password: str):
        self.password = django_make_password(raw_password)

    def check_password(self, raw_password: str) -> bool:
        if not self.password or not raw_password:
            return False
        return django_check_password(raw_password, self.password)

    def save(self, *args, **kwargs):
        if self.email:
            self.email = self.email.strip().lower()
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.email} ({self.role})"


class RevokedToken(models.Model):
    TOKEN_TYPE_CHOICES = [("access", "Access"), ("refresh", "Refresh")]

    jti = models.CharField(max_length=64, unique=True, db_index=True)
    user = models.ForeignKey(
        CustomerProfile,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="revoked_tokens",
    )
    token_type = models.CharField(max_length=16, choices=TOKEN_TYPE_CHOICES, default="access")
    role = models.CharField(max_length=16, blank=True, default="")
    expires_at = models.DateTimeField(db_index=True)
    revoked_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-revoked_at"]

    def __str__(self):
        return f"{self.token_type}:{self.jti[:8]} ({self.role or 'unknown'})"


class Address(models.Model):
    TYPE_CHOICES = [("Home", "Home"), ("Office", "Office"), ("Other", "Other")]

    user = models.ForeignKey(CustomerProfile, on_delete=models.CASCADE, related_name="addresses")
    name = models.CharField(max_length=120)
    phone = models.CharField(max_length=20)
    pincode = models.CharField(max_length=10)
    city = models.CharField(max_length=80)
    state = models.CharField(max_length=80)
    locality = models.CharField(max_length=255)
    building = models.CharField(max_length=160)
    landmark = models.CharField(max_length=160, blank=True, default="")
    address_type = models.CharField(max_length=16, choices=TYPE_CHOICES, default="Home")
    is_default = models.BooleanField(default=False)

    def __str__(self):
        return f"{self.name} — {self.city} ({self.pincode})"


class SavedCard(models.Model):
    user = models.ForeignKey(CustomerProfile, on_delete=models.CASCADE, related_name="saved_cards")
    brand = models.CharField(max_length=32, default="VISA")
    last4 = models.CharField(max_length=4)
    holder_name = models.CharField(max_length=120, blank=True, default="")
    expiry = models.CharField(max_length=16, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.user_id} — {self.brand} •••• {self.last4}"
