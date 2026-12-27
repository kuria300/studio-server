import bcrypt from 'bcrypt'
import { injectable } from 'tsyringe'

const BCRYPT_COST = 12

@injectable()
export class PasswordHasher {
  private readonly dummyHash = bcrypt.hashSync('timing-equaliser-not-a-real-password', BCRYPT_COST)

  hash(password: string) {
    return bcrypt.hash(password, BCRYPT_COST)
  }

  verify(password: string, hash: string | null) {
    return bcrypt.compare(password, hash ?? this.dummyHash)
  }
}
