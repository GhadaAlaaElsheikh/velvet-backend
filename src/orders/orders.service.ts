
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
  ) {}

  // Create Order
  async create(body: CreateOrderDto, userId?: string) {

    // Calculate shipping price
    const governorate = body.governorate.trim().toLowerCase();

    const shippingPrice = SHIPPING_PRICES[governorate];

    if (shippingPrice === undefined) {
      throw new BadRequestException("Invalid governorate");
    }

    // Check user only if the order belongs to a logged-in user
    if (userId) {
      const user = await this.userModel.findById(userId);

      if (!user) {
        throw new NotFoundException("User not found");
      }
    }

    // Get products and calculate prices from database
    const calculatedItems = await Promise.all(
      body.items.map(async (item) => {
        const product = await this.productModel.findById(
          item.product,
        );

        if (!product) {
          throw new NotFoundException(
            `Product not found: ${item.product}`,
          );
        }

        // Use product price or selected size price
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

    // Calculate subtotal using database prices
    const subtotal = calculatedItems.reduce(
      (total, item) =>
        total + item.price * item.quantity,
      0,
    );

    // Calculate total price
    const totalPrice = subtotal + shippingPrice;

    // Create Order
    const order = await this.orderModel.create({
      ...(userId ? { user: userId } : {}),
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

    // Populate order products
    const populatedOrder = await this.orderModel
      .findById(order._id)
      .populate("items.product");

    if (!populatedOrder) {
      throw new NotFoundException("Order not found");
    }

    const itemsText = (populatedOrder.items as any[])
      .map((item) => {
        const product = item.product;

        let text = `🛍️ ${
          product?.name || "Unknown Product"
        } × ${item.quantity} — ${
          item.price * item.quantity
        } EGP`;

        if (item.scent) {
          text += `\n🌸 Scent: ${item.scent}`;
        }

        return text;
      })
      .join("\n\n");

    // Telegram message
    const message = `
🛍️ NEW VELVET ORDER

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

🚚 Shipping: ${shippingPrice} EGP

💵 Total: ${totalPrice} EGP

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
