
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";

import { InjectModel } from "@nestjs/mongoose";
import { Model, Types } from "mongoose";

import { Order } from "./schemas/order.schema";
import { CreateOrderDto } from "./dto/create-order.dto";
import { sendTelegramMessage } from "src/utils/telegram";
import { User } from "src/users/schemas/user.schema";
import { Product } from "src/products/schemas/product.schema";
import { Category } from "src/categories/schemas/category.schema";

// Shipping prices by governorate
const SHIPPING_PRICES: Record<string, number> = {
  monufia: 50,

  cairo: 70,
  giza: 70,

  sharqia: 80,
  gharbia: 80,
  dakahlia: 80,
  qalyubia: 80,
  kafr_elsheikh: 80,
  beheira: 80,
  damietta: 80,
  port_said: 80,
  ismailia: 80,
  suez: 80,
  alexandria: 80,

  fayoum: 90,
  beni_suef: 90,
  minya: 90,
  assiut: 90,
  sohag: 90,
  qena: 90,
  luxor: 90,
  aswan: 90,

  south_sinai: 120,
  red_sea: 120,
  hurghada: 120,
  matrouh: 120,
  sharm_elsheikh: 120,
  new_valley: 120,
};

@Injectable()
export class OrdersService {
  constructor(
    @InjectModel(Order.name)
    private readonly orderModel: Model<Order>,

    @InjectModel(User.name)
    private readonly userModel: Model<User>,

    @InjectModel(Product.name)
    private readonly productModel: Model<Product>,

    @InjectModel(Category.name)
    private readonly categoryModel: Model<Category>,
  ) {}

async getDiscoverProducts() {
  const categoryId = new Types.ObjectId(
    "6a74a9edc12362452e2523fa",
  );
console.log("PRODUCT COLLECTION:", this.productModel.collection.name);

console.log(
  "TOTAL PRODUCTS:",
  await this.productModel.countDocuments(),
);

console.log(
  "SAMPLE PRODUCTS:",
  await this.productModel.find().limit(3).select("name category").lean(),
);
  const products = await this.productModel
    .find({
      category: categoryId,
      stock: { $gt: 0 },
      isGiftBag: { $ne: true },
    })
    .select("name description images price category gender scents sizes stock")
    .sort({ createdAt: -1 })
    .lean();

  console.log("DISCOVER PRODUCTS COUNT:", products.length);
console.log("PRODUCT COLLECTION:", this.productModel.collection.name);

console.log(
  "TOTAL PRODUCTS:",
  await this.productModel.countDocuments(),
);

console.log(
  "SAMPLE PRODUCTS:",
  await this.productModel.find().limit(3).select("name category").lean(),
);
  return products;
}

  // Create Order
  async create(body: CreateOrderDto, userId?: string) {
    // Shipping
    const governorate = body.governorate.trim().toLowerCase();
    const shippingPrice = SHIPPING_PRICES[governorate];

    if (shippingPrice === undefined) {
      throw new BadRequestException("Invalid governorate");
    }

    // Check User
    if (userId) {
      const user = await this.userModel.findById(userId);

      if (!user) {
        throw new NotFoundException("User not found");
      }
    }

    // Separate regular and Discover items
    const regularItems = body.items.filter(
      (item) => (item.itemType || "regular") === "regular",
    );

    const discoverItems = body.items.filter(
      (item) => item.itemType === "discover",
    );

    if (
      regularItems.length + discoverItems.length !==
      body.items.length
    ) {
      throw new BadRequestException("Invalid item type");
    }

    // Group Discover items by group ID
    const discoverGroups = new Map<string, typeof discoverItems>();

    for (const item of discoverItems) {
      if (!item.discoverGroupId) {
        throw new BadRequestException(
          "Discover items must have a group ID",
        );
      }

      const group = discoverGroups.get(item.discoverGroupId) || [];
      group.push(item);

      discoverGroups.set(item.discoverGroupId, group);
    }

    // Validate each Discover group
    for (const [groupId, items] of discoverGroups) {
      if (items.length !== 4) {
        throw new BadRequestException(
          `Discover group ${groupId} must contain exactly 4 perfumes`,
        );
      }

      const productIds = items.map((item) => item.product);
      const uniqueIds = new Set(productIds);

      if (uniqueIds.size !== 4) {
        throw new BadRequestException(
          `Discover group ${groupId} must contain 4 different perfumes`,
        );
      }

      for (const item of items) {
        if (item.quantity !== 1) {
          throw new BadRequestException(
            "Each Discover perfume must have quantity 1",
          );
        }
      }
    }

    // Get Perfumes category when Discover items exist
    let perfumesCategory: any = null;

    if (discoverItems.length > 0) {
      perfumesCategory = await this.categoryModel.findOne({
        name: "Luxury Perfumes",
      });

      if (!perfumesCategory) {
        throw new NotFoundException("Perfumes category not found");
      }
    }

    const calculatedItems: any[] = [];
    let subtotal = 0;

    // Calculate Discover items
    for (const item of discoverItems) {
      const product = await this.productModel.findOne({
        _id: item.product,
        category: perfumesCategory._id,
        stock: { $gt: 0 },
        isGiftBag: { $ne: true },
      });

      if (!product) {
        throw new BadRequestException(
          `Invalid or unavailable Discover perfume: ${item.product}`,
        );
      }

      calculatedItems.push({
        product: product._id,
        quantity: 1,
        size: "3 ML",
        price: 30,
        scent: item.scent,
        itemType: "discover",
        discoverGroupId: item.discoverGroupId,
      });

      subtotal += 30;
    }

    // Calculate Regular items
    for (const item of regularItems) {
      const product = await this.productModel.findById(item.product);

      if (!product) {
        throw new NotFoundException(
          `Product not found: ${item.product}`,
        );
      }

      let finalPrice = product.price;

      if (product.sizes && product.sizes.length > 0) {
        const selectedSize = product.sizes.find(
          (size) =>
            size.name.trim().toLowerCase() ===
            item.size.trim().toLowerCase(),
        );

        if (!selectedSize) {
          throw new NotFoundException(
            `Size ${item.size} not found for ${product.name}`,
          );
        }

        finalPrice = selectedSize.price;
      }

      calculatedItems.push({
        product: product._id,
        quantity: item.quantity,
        size: item.size,
        price: finalPrice,
        scent: item.scent,
        itemType: "regular",
      });

      subtotal += finalPrice * item.quantity;
    }

    // Determine order type automatically
    let orderType = "regular";

    if (discoverItems.length > 0 && regularItems.length > 0) {
      orderType = "mixed";
    } else if (discoverItems.length > 0) {
      orderType = "discover";
    }

    // Validate submitted order type if provided
    if (body.orderType && body.orderType !== orderType) {
      throw new BadRequestException(
        "Order type does not match the selected items",
      );
    }

    // Total
    subtotal = Number(subtotal.toFixed(2));
    const totalPrice = subtotal + shippingPrice;

    // Save Order
    const order = await this.orderModel.create({
      ...(userId ? { user: userId } : {}),
      orderType,
      isDiscover: discoverItems.length > 0,
      firstName: body.firstName,
      lastName: body.lastName,
      email: body.email,
      phone: body.phone,
      country: body.country,
      governorate: body.governorate,
      city: body.city,
      address: body.address,
      items: calculatedItems,
      shippingPrice,
      totalPrice,
    });

    // Populate Products
    const populatedOrder = await this.orderModel
      .findById(order._id)
      .populate("items.product");

    if (!populatedOrder) {
      throw new NotFoundException("Order not found");
    }

    // Telegram Products Message
    const telegramItems: string[] = [];

    // Regular products
    if (regularItems.length > 0) {
      telegramItems.push("🛍️ REGULAR PRODUCTS");

      const regularCalculatedItems = (populatedOrder.items as any[]).filter(
        (item) => item.itemType === "regular",
      );

      for (const item of regularCalculatedItems) {
        const product = item.product;

        telegramItems.push(
          `• ${product?.name || "Unknown Product"} × ${item.quantity} — ${
            item.price * item.quantity
          } EGP\n📏 Size: ${item.size}${
            item.scent ? `\n🌸 Scent: ${item.scent}` : ""
          }`,
        );
      }
    }

    // Discover groups
    for (const [groupId] of discoverGroups) {
      telegramItems.push(`\n🎁 DISCOVER COLLECTION`);

      const groupItems = (populatedOrder.items as any[]).filter(
        (item) =>
          item.itemType === "discover" &&
          item.discoverGroupId === groupId,
      );

      for (const item of groupItems) {
        const product = item.product;

        telegramItems.push(
          `• ${product?.name || "Unknown Product"} — ${item.size}`,
        );
      }

      telegramItems.push("Group Price: 120 EGP");
    }

    const message = `
🛍️ NEW VELVET ORDER

📦 Order Type: ${orderType.toUpperCase()}

👤 Customer:
${body.firstName} ${body.lastName}

📧 Email:
${body.email}

📱 Phone:
${body.phone}

📍 Shipping Address:
Country: ${body.country}
Governorate: ${body.governorate}
City: ${body.city}
Address: ${body.address}

📦 Products:
${telegramItems.join("\n\n")}

💵 Subtotal: ${subtotal} EGP
🚚 Shipping: ${shippingPrice} EGP

💰 Total: ${totalPrice} EGP

📌 Status: Pending
`;

    await sendTelegramMessage(message);

    return order;
  }

  // Get All Orders
  async findAll() {
    return this.orderModel
      .find()
      .populate("user")
      .populate("items.product")
      .sort({ createdAt: -1 });
  }

  // Get Orders By User
  async findByUser(userId: string) {
    return this.orderModel
      .find({ user: userId })
      .populate("items.product")
      .sort({ createdAt: -1 });
  }

  // Get One Order
  async findOne(id: string) {
    const order = await this.orderModel
      .findById(id)
      .populate("user")
      .populate("items.product");

    if (!order) {
      throw new NotFoundException("Order not found");
    }

    return order;
  }

  // Update Order Status
  async updateStatus(id: string, status: string) {
    const order = await this.orderModel.findByIdAndUpdate(
      id,
      { status },
      { new: true },
    );

    if (!order) {
      throw new NotFoundException("Order not found");
    }

    return order;
  }

  // Delete Order
  async remove(id: string) {
    const order = await this.orderModel.findByIdAndDelete(id);

    if (!order) {
      throw new NotFoundException("Order not found");
    }

    return {
      message: "Order deleted successfully",
    };
  }
}
