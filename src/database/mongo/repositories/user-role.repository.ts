import { Inject, Injectable } from '@nestjs/common';
import type { UserRoleRow } from '../../types/user-role.row';
import type { IUserRoleRepository } from '../../../modules/user/interfaces/user-role-repository.interface';
import { MONGO_MODELS } from '../mongo.models';
import type { MongoModels } from '../mongo.models';
import type { UserRoleDoc } from '../schemas/user-role.schema';

function mapUserRole(doc: UserRoleDoc): UserRoleRow {
  return {
    id: doc._id.toString(),
    userId: doc.userId,
    role: doc.role,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

@Injectable()
export class MongoUserRoleRepository implements IUserRoleRepository {
  constructor(@Inject(MONGO_MODELS) private readonly models: MongoModels) {}

  async listByUserId(userId: string): Promise<UserRoleRow[]> {
    const docs = await this.models.UserRole.find({ userId })
      .sort({ createdAt: 1 })
      .lean<UserRoleDoc[]>();
    return docs.map(mapUserRole);
  }

  async listRoleNames(userId: string): Promise<string[]> {
    const docs = await this.models.UserRole.find({ userId })
      .select({ role: 1, _id: 0 })
      .lean<{ role: string }[]>();
    return docs.map((d) => d.role);
  }

  async add(userId: string, role: string): Promise<UserRoleRow> {
    const doc = await this.models.UserRole.findOneAndUpdate(
      { userId, role },
      { $setOnInsert: { userId, role } },
      { upsert: true, new: true },
    ).lean<UserRoleDoc>();
    if (!doc) throw new Error('Failed to upsert user_role');
    return mapUserRole(doc);
  }

  async remove(userId: string, role: string): Promise<void> {
    await this.models.UserRole.deleteOne({ userId, role });
  }
}
