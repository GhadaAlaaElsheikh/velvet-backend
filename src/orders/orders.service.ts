
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";

import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";

import { Order } from "./schemas/order.schema";
import { CreateOrderDto } from "./dto/create-order.dto";
import { sendTelegramMessage } from "src/utils/telegram";
import { User } from "src/users/schemas/user.schema";
import { Product } from "src/products/schemas/product.schema";
import { Category } from "src/categories/schemas/category.schema";

// Shipping prices by governorate
const SHIPPING_PRICES: Record<string, number> = {
  // 50 EGP
  monufia: 50,

  // 70 EGP
  cairo: 70,
  giza: 70,

  // 80 EGP - Delta, Canal Cities, Alexandria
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

  // 90 EGP - Upper Egypt
  fayoum: 90,
  beni_suef: 90,
  minya: 90,
  assiut: 90,
  sohag: 90,
  qena: 90,
  luxor: 90,
  aswan: 90,

  // 120 EGP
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

  // Get Discover Products
  async getDiscoverProducts() {
    const category = await this.categoryModel.findOne({
      name: "Perfumes",
    });

    if (!category) {
      throw new NotFoundException("Perfumes category not found");
    }

    const products = await this.productModel
      .find({
        category: category._id,
        stock: { $gt: 0 },
        isGiftBag: false,
      })
      .select("name description images price category gender scents")
      .sort({ createdAt: -1 });

    return products;
  }

  
   
  // Create Order
  async create(body: CreateOrderDto, userId?: string) {
    const governorate = body.governorate.trim().toLowerCase();
    const shippingPrice = SHIPPING_PRICES[governorate];

    if (shippingPrice === undefined) {
      throw new BadRequestException("Invalid governorate");
    }

    if (userId) {
      const user = await this.userModel.findById(userId);

      if (!user) {
        throw new NotFoundException("User not found");
      }
    }

    const orderType = body.orderType || "regular";
    let calculatedItems: any[] = [];
    let subtotal = 0;

    if (orderType === "discover") {
      if (body.items.length !== 4) {
        throw new BadRequestException(
          "Discover must contain exactly 4 perfumes",
        );
      }

      const productIds = body.items.map((item) => item.product);
      const uniqueIds = new Set(productIds);

      if (uniqueIds.size !== 4) {
        throw new BadRequestException(
          "Discover must contain 4 different perfumes",
        );
      }

      const category = await this.categoryModel.findOne({
        name: "Perfumes",
      });

      if (!category) {
        throw new NotFoundException("Perfumes category not found");
      }

      calculatedItems = await Promise.all(
        body.items.map(async (item) => {
          if (item.quantity !== 1) {
            throw new BadRequestException(
              "Each Discover perfume must have quantity 1",
            );
          }

          const product = await this.productModel.findOne({
            _id: item.product,
            category: category._id,
            stock: { $gt: 0 },
            isGiftBag: false,
          });

          if (!product) {
            throw new BadRequestException(
              `Invalid or unavailable Discover perfume: ${item.product}`,
            );
          }

          return {
            product: product._id,
            quantity: 1,
            size: "3 ML",
            price: 30,
            scent: item.scent,
          };
        }),
      );

      subtotal = 120;
    } else {
      calculatedItems = await Promise.all(
        body.items.map(async (item) => {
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

          return {
            product: product._id,
            quantity: item.quantity,
            size: item.size,
            price: finalPrice,
            scent: item.scent,
          };
        }),
      );

      subtotal = calculatedItems.reduce(
        (total, item) => total + item.price * item.quantity,
        0,
      );
    }

    const totalPrice = subtotal + shippingPrice;

    const order = await this.orderModel.create({
      ...(userId ? { user: userId } : {}),
      orderType,
      isDiscover: orderType === "discover",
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

    const populatedOrder = await this.orderModel
      .findById(order._id)
      .populate("items.product");

    if (!populatedOrder) {
      throw new NotFoundException("Order not found");
    }

    const itemsText = (populatedOrder.items as any[])
      .map((item) => {
        const product = item.product;

        return `🛍️ ${
          product?.name || "Unknown Product"
        } × ${item.quantity} — ${
          item.price * item.quantity
        } EGP\n📏 Size: ${item.size}${
          item.scent ? `\n🌸 Scent: ${item.scent}` : ""
        }`;
      })
      .join("\n\n");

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
${itemsText}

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
