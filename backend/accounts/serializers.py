from rest_framework import serializers
from .models import Address, CustomerProfile, SavedCard


class CustomerProfileSerializer(serializers.ModelSerializer):
    class Meta:
        model = CustomerProfile
        exclude = ("password",)


class AddressSerializer(serializers.ModelSerializer):
    class Meta:
        model = Address
        fields = "__all__"


class SavedCardSerializer(serializers.ModelSerializer):
    class Meta:
        model = SavedCard
        fields = "__all__"


def serialize_user(user: CustomerProfile):
    return {
        "id": str(user.id),
        "role": user.role,
        "phone": user.phone,
        "email": user.email,
        "firstName": user.first_name,
        "lastName": user.last_name,
        "screenName": user.screen_name,
        "storeName": user.store_name,
        "gender": user.gender,
        "dob": (user.dob.isoformat() if hasattr(user.dob, "isoformat") else str(user.dob)) if user.dob else "",
        "walletBalance": float(user.wallet_balance or 0),
        "isActive": bool(user.is_active),
        "createdAt": user.created_at.isoformat() if user.created_at else None,
    }


def serialize_address(addr: Address):
    return {
        "id": str(addr.id),
        "userId": str(addr.user_id),
        "name": addr.name,
        "phone": addr.phone,
        "pincode": addr.pincode,
        "city": addr.city,
        "state": addr.state,
        "locality": addr.locality,
        "building": addr.building,
        "landmark": addr.landmark,
        "type": addr.address_type,
        "isDefault": bool(addr.is_default),
    }


def serialize_card(card: SavedCard):
    return {
        "id": str(card.id),
        "brand": card.brand,
        "last4": card.last4,
        "holderName": card.holder_name,
        "expiry": card.expiry,
    }
