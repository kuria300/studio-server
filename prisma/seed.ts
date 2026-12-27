import 'dotenv/config'
import { PrismaPg } from '@prisma/adapter-pg'
import bcrypt from 'bcrypt'
import { PrismaClient, Role, Silhouette } from '#prisma'

// Catalogue data embedded from the "Studio Apparel Shop" design (constants P, CATS, SIZES, SG).
// Prices are whole KSh; `was` is the previous price, so a product with `was` is on sale.
// Photos are Unsplash License images (free commercial use) stored in the S3/MinIO bucket under
// products/. Replace them with photos of the real stock before launch.

const STARTING_STOCK = 25
const BCRYPT_COST = 12
// Fixed timestamps so the "latest" sort shows products in the design's order (first = newest).
const CATALOGUE_EPOCH = Date.UTC(2026, 0, 1)

const categories = [
  { slug: 'hoodies', name: 'Hoodies' },
  { slug: 'tops', name: 'Tops' },
  { slug: 'bottoms', name: 'Bottoms' },
  { slug: 'outerwear', name: 'Outerwear' },
  { slug: 'footwear', name: 'Footwear' },
  { slug: 'accessories', name: 'Accessories' },
]

const sizesByCategory: Record<string, string[]> = {
  default: ['S', 'M', 'L', 'XL', 'XXL'],
  footwear: ['40', '41', '42', '43', '44'],
  accessories: ['One size'],
}

const apparelSizeGuide = {
  unit: 'in',
  appliesTo: ['hoodies', 'tops', 'bottoms', 'outerwear'],
  rows: [
    ['S', '24.5', '26.0', '24.0'],
    ['M', '25.5', '27.0', '24.5'],
    ['L', '26.5', '28.0', '25.0'],
    ['XL', '27.5', '29.0', '25.5'],
    ['XXL', '28.5', '29.5', '26.0'],
  ],
}

interface SeedProduct {
  slug: string
  name: string
  category: string
  description: string
  price: number
  was?: number
  /** File name under `products/` in the S3 bucket (see S3_PUBLIC_URL). */
  img?: string
  /** The colour the photo shows; defaults to the first colour. */
  imgColor?: string
  badge?: string
  badgeDark?: boolean
  silhouette: keyof typeof Silhouette
  colors: [name: string, hex: string][]
}

const products: SeedProduct[] = [
  { slug: 'oversized-boxy-hoodie', name: 'Oversized Boxy Hoodie', category: 'hoodies', description: 'Matte Black · Heavy 480GSM', price: 3600, was: 4800, img: 'oversized-boxy-hoodie.jpg', badge: '-25% Flash offer', silhouette: 'HOODIE', colors: [['Matte Black', '#1d1d1f'], ['Ash', '#9a9a9e']] },
  { slug: 'washed-olive-hoodie', name: 'Washed Olive Heavyweight Hoodie', category: 'hoodies', description: 'Washed Olive · French Terry', price: 4800, img: 'washed-olive-hoodie.jpg', badge: 'Bestseller', silhouette: 'HOODIE', colors: [['Olive', '#6b6f3e'], ['Black', '#1d1d1f']] },
  { slug: 'raw-edge-top', name: 'Raw Edge French Terry Top', category: 'tops', description: 'Chalk White · Relaxed Drop', price: 2800, was: 4000, img: 'raw-edge-top.jpg', badge: 'Deal of the day · -30%', badgeDark: true, silhouette: 'TEE', colors: [['Chalk White', '#ece9e2'], ['Charcoal', '#3a3b3f']] },
  { slug: 'essential-leather-sneaker', name: 'Essential Leather Sneaker', category: 'footwear', description: 'Pure White · Nappa Leather', price: 4500, was: 6000, img: 'essential-leather-sneaker.jpg', badge: 'Save KSh 1,500 today', badgeDark: true, silhouette: 'SHOE', colors: [['Pure White', '#f5f5f4'], ['Black', '#1d1d1f']] },
  { slug: 'sculpted-sole-runner', name: 'Sculpted Sole Runner', category: 'footwear', description: 'Stealth Black · Technical Vibram', price: 6500, img: 'sculpted-sole-runner.jpg', silhouette: 'SHOE', colors: [['Stealth Black', '#1d1d1f']] },
  { slug: 'high-top-canvas', name: 'High-Top Canvas Minimalist', category: 'footwear', description: 'Cream Off-White · Vulcanized', price: 5500, img: 'high-top-canvas.jpg', silhouette: 'SHOE', colors: [['Cream', '#efe7d6']] },
  { slug: 'premium-oversized-hoodie', name: 'Premium Oversized Hoodie', category: 'hoodies', description: 'Black · 420GSM Loopback', price: 4500, img: 'premium-oversized-hoodie.jpg', badge: 'Trending', silhouette: 'HOODIE', colors: [['Black', '#1d1d1f'], ['Bone', '#e6e0d3']] },
  { slug: 'minimalist-trench-coat', name: 'Minimalist Trench Coat', category: 'outerwear', description: 'Camel · Water-resistant Cotton', price: 7000, img: 'minimalist-trench-coat.jpg', imgColor: 'Black', badge: 'Bestseller', silhouette: 'COAT', colors: [['Camel', '#b08a5a'], ['Black', '#1d1d1f']] },
  { slug: 'studio-essential-tee', name: 'Studio Essential T-Shirt', category: 'tops', description: 'White · 240GSM Cotton', price: 1500, img: 'studio-essential-tee.jpg', silhouette: 'TEE', colors: [['White', '#f5f5f4'], ['Black', '#1d1d1f']] },
  { slug: 'slim-charcoal-jeans', name: 'Slim-Fit Charcoal Jeans', category: 'bottoms', description: 'Charcoal · Selvedge Denim', price: 3800, img: 'slim-charcoal-jeans.jpg', silhouette: 'PANTS', colors: [['Charcoal', '#3a3b3f']] },
  { slug: 'raw-sweatpant', name: 'Raw Sweatpant', category: 'bottoms', description: 'Ash Grey · French Terry', price: 3500, img: 'raw-sweatpant.jpg', silhouette: 'PANTS', colors: [['Ash Grey', '#9a9a9e'], ['Olive', '#6b6f3e']] },
  { slug: 'ribbed-wool-beanie', name: 'Ribbed Wool Beanie', category: 'accessories', description: 'Black · Merino Wool', price: 800, img: 'ribbed-wool-beanie.jpg', silhouette: 'BEANIE', colors: [['Black', '#1d1d1f'], ['Olive', '#6b6f3e']] },
]

const sharedCopy = {
  fit: 'Boxy, dropped shoulder with a cropped body. Take your usual size for a relaxed fit, or size up for a runway drape.',
  sustainability: 'GOTS-certified organic cotton, low-impact dyes and carbon-neutral delivery on every order.',
  shipping: 'Standard delivery is free on orders of KSh 7,500 or more (2–3 business days). Next-day delivery is KSh 2,000. Free returns within 30 days.',
}

const apparelDetails = {
  fabric:
    'Milled from custom-spun 480 GSM French Terry cotton. Tight loopback interior provides unyielding thermal insulation while preserving breathability.',
  specs: [
    ['Weight', '480 GSM heavyweight'],
    ['Stitching', 'Double-needle coverstitch'],
    ['Shrinkage', 'Pre-shrunk 0.8% variance'],
    ['Hardware', 'Matte cast metal aglets'],
  ],
  ...sharedCopy,
}

const footwearDetails = {
  fabric:
    'Milled from custom-spun full-grain leather and natural rubber. Stitched uppers on a cushioned, hand-finished sole.',
  specs: [
    ['Upper', 'Nappa leather'],
    ['Stitching', 'Double-needle coverstitch'],
    ['Sole', 'Vibram rubber'],
    ['Hardware', 'Matte cast metal aglets'],
  ],
  ...sharedCopy,
}

class CatalogueSeeder {
  private readonly skus = new Set<string>()
  private warnedNoMedia = false

  constructor(private readonly prisma: PrismaClient) {}

  async run() {
    const categoryIds = await this.seedCategories()
    await this.seedSizeGuides(categoryIds)
    for (const [index, product] of products.entries()) {
      await this.seedProduct(product, index, categoryIds)
    }
    await this.seedAdmin()
    console.log(
      `Seeded ${categories.length} categories, ${apparelSizeGuide.appliesTo.length} size guides, ` +
        `${products.length} products, ${this.skus.size} variants.`,
    )
  }

  private async seedCategories() {
    const ids = new Map<string, string>()
    for (const [position, category] of categories.entries()) {
      const row = await this.prisma.category.upsert({
        where: { slug: category.slug },
        create: { ...category, position },
        update: { name: category.name, position },
      })
      ids.set(category.slug, row.id)
    }
    return ids
  }

  private async seedSizeGuides(categoryIds: Map<string, string>) {
    for (const slug of apparelSizeGuide.appliesTo) {
      const categoryId = this.requireId(categoryIds, slug)
      const guide = await this.prisma.sizeGuide.upsert({
        where: { categoryId },
        create: { categoryId, unit: apparelSizeGuide.unit },
        update: { unit: apparelSizeGuide.unit },
      })
      for (const [position, [size, chest, length, sleeve]] of apparelSizeGuide.rows.entries()) {
        await this.prisma.sizeGuideRow.upsert({
          where: { sizeGuideId_size: { sizeGuideId: guide.id, size } },
          create: { sizeGuideId: guide.id, size, chest, length, sleeve, position },
          update: { chest, length, sleeve, position },
        })
      }
    }
  }

  private async seedProduct(product: SeedProduct, index: number, categoryIds: Map<string, string>) {
    const fields = {
      name: product.name,
      description: product.description,
      categoryId: this.requireId(categoryIds, product.category),
      price: product.price,
      compareAtPrice: product.was ?? null,
      badge: product.badge ?? null,
      badgeDark: product.badgeDark ?? false,
      silhouette: Silhouette[product.silhouette],
      details: product.category === 'footwear' ? footwearDetails : apparelDetails,
    }
    const row = await this.prisma.product.upsert({
      where: { slug: product.slug },
      create: { slug: product.slug, ...fields, createdAt: new Date(CATALOGUE_EPOCH - index * 60_000) },
      update: fields,
    })

    const sizes = sizesByCategory[product.category] ?? sizesByCategory.default
    const colorIds: string[] = []
    for (const [position, [name, hex]] of product.colors.entries()) {
      const color = await this.prisma.productColor.upsert({
        where: { productId_name: { productId: row.id, name } },
        create: { productId: row.id, name, hex, position },
        update: { hex, position },
      })
      colorIds.push(color.id)

      for (const size of sizes) {
        const sku = this.sku(product.slug, name, size)
        // Stock is set on create only, so re-running the seed never overwrites real stock levels.
        await this.prisma.productVariant.upsert({
          where: { sku },
          create: { productId: row.id, colorId: color.id, size, sku, stock: STARTING_STOCK },
          update: { productId: row.id, colorId: color.id, size },
        })
      }
    }

    await this.seedPhoto(product, row.id, colorIds)
  }

  /**
   * The seed manages one photo per product: the old public/img paths and its own bucket URLs.
   * Images an admin added elsewhere are left alone.
   */
  private async seedPhoto(product: SeedProduct, productId: string, colorIds: string[]) {
    const mediaBase = process.env.S3_PUBLIC_URL?.trim().replace(/\/+$/, '')
    if (!product.img) return
    if (!mediaBase) {
      if (!this.warnedNoMedia) console.warn('S3_PUBLIC_URL not set: skipping product photos.')
      this.warnedNoMedia = true
      return
    }
    const url = `${mediaBase}/products/${product.img}`
    const colorIndex = Math.max(0, product.colors.findIndex(([name]) => name === product.imgColor))
    const colorName = product.colors[colorIndex][0]

    const managed = await this.prisma.productImage.findMany({
      where: { productId, OR: [{ url: { startsWith: '/img/' } }, { url: { startsWith: `${mediaBase}/products/` } }] },
    })
    const stale = managed.filter((image) => image.url !== url).map((image) => image.id)
    if (stale.length) await this.prisma.productImage.deleteMany({ where: { id: { in: stale } } })

    const data = { colorId: colorIds[colorIndex], alt: `${product.name} in ${colorName}`, position: 0 }
    const current = managed.find((image) => image.url === url)
    if (current) await this.prisma.productImage.update({ where: { id: current.id }, data })
    else await this.prisma.productImage.create({ data: { productId, url, ...data } })
  }

  private async seedAdmin() {
    const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase()
    const password = process.env.SEED_ADMIN_PASSWORD
    if (!email || !password) {
      console.warn('SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD not set: skipping the admin user.')
      return
    }
    if (password.length < 8) {
      console.warn('SEED_ADMIN_PASSWORD is shorter than 8 characters: skipping the admin user.')
      return
    }
    // The password is only set on create; re-running the seed promotes the user but never resets it.
    await this.prisma.user.upsert({
      where: { email },
      create: { email, fullName: 'Studio Admin', role: Role.ADMIN, passwordHash: await bcrypt.hash(password, BCRYPT_COST) },
      update: { role: Role.ADMIN },
    })
    console.log('Admin user upserted.')
  }

  // STU-<SLUG-ABBR>-<COLOR>-<SIZE>, e.g. STU-OBH-MATTEBLACK-M
  private sku(slug: string, color: string, size: string) {
    const abbr = slug
      .split('-')
      .map((word) => word[0])
      .join('')
    const clean = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, '')
    const sku = `STU-${clean(abbr)}-${clean(color)}-${clean(size)}`
    if (this.skus.has(sku)) throw new Error(`Duplicate SKU generated: ${sku}`)
    this.skus.add(sku)
    return sku
  }

  private requireId(ids: Map<string, string>, slug: string) {
    const id = ids.get(slug)
    if (!id) throw new Error(`Unknown category slug in seed data: ${slug}`)
    return id
  }
}

const connectionString = process.env.DIRECT_URL ?? process.env.DATABASE_URL
if (!connectionString) {
  throw new Error('DIRECT_URL or DATABASE_URL must be set to run the seed')
}
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) })

try {
  await new CatalogueSeeder(prisma).run()
} finally {
  await prisma.$disconnect()
}
