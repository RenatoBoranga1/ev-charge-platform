import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  CreatedServiceAccountCredential,
  ServiceAccountDetail,
  ServiceAccountView,
} from '@solis/admin-contracts';
import { Prisma } from '@solis/database';

import type { AdminAuditInput } from '../admin/audit/admin-audit.service';
import { AdminAuditService } from '../admin/audit/admin-audit.service';
import { PrismaService } from '../database/prisma.service';
import type {
  CreateCredentialDto,
  CreateServiceAccountDto,
  RevokeServiceAccountDto,
  SetServiceAccountEnabledDto,
  UpdateServiceAccountDto,
} from './dto/m2m.dto';
import { M2MAuthService } from './m2m-auth.service';
import { fromDatabaseScopes, toDatabaseScopes } from './m2m-scope';

type ActionContext = Pick<
  AdminAuditInput,
  'correlationId' | 'ipAddress' | 'userAgent' | 'userId'
>;

const serviceAccountInclude = {
  credentials: { orderBy: { createdAt: 'desc' as const } },
} satisfies Prisma.ServiceAccountInclude;

type ServiceAccountRecord = Prisma.ServiceAccountGetPayload<{
  include: typeof serviceAccountInclude;
}>;

@Injectable()
export class ServiceAccountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
    private readonly m2mAuth: M2MAuthService,
  ) {}

  async list(tenantId: string): Promise<ServiceAccountView[]> {
    const records = await this.prisma.serviceAccount.findMany({
      include: serviceAccountInclude,
      orderBy: { createdAt: 'desc' },
      where: { tenantId },
    });
    return records.map((record) => this.toView(record));
  }

  async get(tenantId: string, id: string): Promise<ServiceAccountDetail> {
    return this.toDetail(await this.requireOwned(tenantId, id));
  }

  async create(
    tenantId: string,
    input: CreateServiceAccountDto,
    context: ActionContext,
  ): Promise<ServiceAccountDetail> {
    try {
      const record = await this.prisma.$transaction(async (transaction) => {
        const created = await transaction.serviceAccount.create({
          data: {
            createdByUserId: context.userId,
            description: input.description?.trim() || null,
            name: input.name.trim(),
            scopes: toDatabaseScopes(input.scopes),
            tenantId,
          },
          include: serviceAccountInclude,
        });
        await this.audit.record(
          {
            ...context,
            action: 'SERVICE_ACCOUNT_CREATED',
            after: { name: created.name, scopes: input.scopes, status: created.status },
            entityId: created.id,
            entityType: 'SERVICE_ACCOUNT',
            tenantId,
          },
          transaction,
        );
        return created;
      });
      return this.toDetail(record);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Já existe uma Service Account com este nome.');
      }
      throw error;
    }
  }

  async update(
    tenantId: string,
    id: string,
    input: UpdateServiceAccountDto,
    context: ActionContext,
  ): Promise<ServiceAccountDetail> {
    const before = await this.requireOwned(tenantId, id);
    if (before.status === 'REVOKED') {
      throw new BadRequestException('Uma Service Account revogada é imutável.');
    }
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const updated = await transaction.serviceAccount.updateMany({
          data: {
            ...(input.description !== undefined
              ? { description: input.description?.trim() || null }
              : {}),
            ...(input.name !== undefined ? { name: input.name.trim() } : {}),
            ...(input.scopes !== undefined ? { scopes: toDatabaseScopes(input.scopes) } : {}),
            version: { increment: 1 },
          },
          where: { id, tenantId, version: input.version },
        });
        if (updated.count !== 1) throw this.versionConflict();
        const after = await transaction.serviceAccount.findUniqueOrThrow({
          include: serviceAccountInclude,
          where: { id },
        });
        await this.audit.record(
          {
            ...context,
            action:
              input.scopes === undefined
                ? 'SERVICE_ACCOUNT_UPDATED'
                : 'SERVICE_ACCOUNT_SCOPES_UPDATED',
            after: this.auditState(after),
            before: this.auditState(before),
            entityId: id,
            entityType: 'SERVICE_ACCOUNT',
            tenantId,
          },
          transaction,
        );
        return this.toDetail(after);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Já existe uma Service Account com este nome.');
      }
      throw error;
    }
  }

  async setEnabled(
    tenantId: string,
    id: string,
    input: SetServiceAccountEnabledDto,
    context: ActionContext,
  ): Promise<ServiceAccountDetail> {
    const before = await this.requireOwned(tenantId, id);
    if (before.status === 'REVOKED') {
      throw new BadRequestException('Uma Service Account revogada não pode ser reativada.');
    }
    const status = input.enabled ? 'ACTIVE' : 'DISABLED';
    return this.prisma.$transaction(async (transaction) => {
      const result = await transaction.serviceAccount.updateMany({
        data: {
          disabledAt: input.enabled ? null : new Date(),
          disabledByUserId: input.enabled ? null : context.userId,
          status,
          version: { increment: 1 },
        },
        where: { id, tenantId, version: input.version },
      });
      if (result.count !== 1) throw this.versionConflict();
      const after = await transaction.serviceAccount.findUniqueOrThrow({
        include: serviceAccountInclude,
        where: { id },
      });
      await this.audit.record(
        {
          ...context,
          action: input.enabled ? 'SERVICE_ACCOUNT_REACTIVATED' : 'SERVICE_ACCOUNT_DISABLED',
          after: { status },
          before: { status: before.status },
          entityId: id,
          entityType: 'SERVICE_ACCOUNT',
          tenantId,
        },
        transaction,
      );
      return this.toDetail(after);
    });
  }

  async revoke(
    tenantId: string,
    id: string,
    input: RevokeServiceAccountDto,
    context: ActionContext,
  ): Promise<ServiceAccountDetail> {
    const before = await this.requireOwned(tenantId, id);
    if (before.status === 'REVOKED') return this.toDetail(before);
    const now = new Date();
    return this.prisma.$transaction(async (transaction) => {
      const result = await transaction.serviceAccount.updateMany({
        data: {
          revocationReason: input.reason.trim(),
          revokedAt: now,
          revokedByUserId: context.userId,
          status: 'REVOKED',
          version: { increment: 1 },
        },
        where: { id, tenantId, version: input.version },
      });
      if (result.count !== 1) throw this.versionConflict();
      await transaction.serviceAccountCredential.updateMany({
        data: { revokedAt: now, revokedByUserId: context.userId, status: 'REVOKED' },
        where: { serviceAccountId: id, status: 'ACTIVE' },
      });
      const after = await transaction.serviceAccount.findUniqueOrThrow({
        include: serviceAccountInclude,
        where: { id },
      });
      await this.audit.record(
        {
          ...context,
          action: 'SERVICE_ACCOUNT_REVOKED',
          after: { reason: input.reason.trim(), status: 'REVOKED' },
          before: { status: before.status },
          entityId: id,
          entityType: 'SERVICE_ACCOUNT',
          tenantId,
        },
        transaction,
      );
      return this.toDetail(after);
    });
  }

  async createCredential(
    tenantId: string,
    serviceAccountId: string,
    input: CreateCredentialDto,
    context: ActionContext,
  ): Promise<CreatedServiceAccountCredential> {
    const account = await this.requireOwned(tenantId, serviceAccountId);
    if (account.status !== 'ACTIVE') {
      throw new BadRequestException('Ative a Service Account antes de criar credenciais.');
    }
    const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
    if (expiresAt && expiresAt <= new Date()) {
      throw new BadRequestException('A expiração da credencial deve estar no futuro.');
    }
    const parent = input.rotationParentId
      ? account.credentials.find((credential) => credential.id === input.rotationParentId)
      : undefined;
    if (input.rotationParentId && !parent) {
      throw new NotFoundException('Credencial anterior não encontrada.');
    }
    const generated = this.m2mAuth.generateCredential();
    const secretHash = await this.m2mAuth.hashSecret(generated.clientSecret);
    const created = await this.prisma.$transaction(async (transaction) => {
      const credential = await transaction.serviceAccountCredential.create({
        data: {
          clientId: generated.clientId,
          expiresAt,
          rotationParentId: parent?.id,
          secretHash,
          serviceAccountId,
        },
      });
      if (input.revokePrevious && parent?.status === 'ACTIVE') {
        await transaction.serviceAccountCredential.update({
          data: { revokedAt: new Date(), revokedByUserId: context.userId, status: 'REVOKED' },
          where: { id: parent.id },
        });
      }
      await this.audit.record(
        {
          ...context,
          action: parent ? 'SERVICE_ACCOUNT_CREDENTIAL_ROTATED' : 'SERVICE_ACCOUNT_CREDENTIAL_CREATED',
          after: {
            clientId: credential.clientId,
            credentialId: credential.id,
            expiresAt,
            previousCredentialRevoked: Boolean(input.revokePrevious && parent),
          },
          entityId: serviceAccountId,
          entityType: 'SERVICE_ACCOUNT',
          tenantId,
        },
        transaction,
      );
      return credential;
    });
    return {
      clientId: created.clientId,
      clientSecret: generated.clientSecret,
      credentialId: created.id,
      expiresAt: created.expiresAt?.toISOString() ?? null,
    };
  }

  async revokeCredential(
    tenantId: string,
    serviceAccountId: string,
    credentialId: string,
    context: ActionContext,
  ): Promise<ServiceAccountDetail> {
    const account = await this.requireOwned(tenantId, serviceAccountId);
    const credential = account.credentials.find((candidate) => candidate.id === credentialId);
    if (!credential) throw new NotFoundException('Credencial não encontrada.');
    if (credential.status === 'ACTIVE') {
      await this.prisma.$transaction(async (transaction) => {
        await transaction.serviceAccountCredential.updateMany({
          data: { revokedAt: new Date(), revokedByUserId: context.userId, status: 'REVOKED' },
          where: { id: credentialId, serviceAccountId, status: 'ACTIVE' },
        });
        await this.audit.record(
          {
            ...context,
            action: 'SERVICE_ACCOUNT_CREDENTIAL_REVOKED',
            after: { clientId: credential.clientId, credentialId, status: 'REVOKED' },
            entityId: serviceAccountId,
            entityType: 'SERVICE_ACCOUNT',
            tenantId,
          },
          transaction,
        );
      });
    }
    return this.get(tenantId, serviceAccountId);
  }

  private async requireOwned(tenantId: string, id: string): Promise<ServiceAccountRecord> {
    const account = await this.prisma.serviceAccount.findFirst({
      include: serviceAccountInclude,
      where: { id, tenantId },
    });
    if (!account) throw new NotFoundException('Service Account não encontrada.');
    return account;
  }

  private toView(record: ServiceAccountRecord): ServiceAccountView {
    return {
      createdAt: record.createdAt.toISOString(),
      description: record.description,
      id: record.id,
      lastUsedAt: record.lastUsedAt?.toISOString() ?? null,
      name: record.name,
      revokedAt: record.revokedAt?.toISOString() ?? null,
      scopes: fromDatabaseScopes(record.scopes),
      status: record.status,
      updatedAt: record.updatedAt.toISOString(),
      version: record.version,
    };
  }

  private toDetail(record: ServiceAccountRecord): ServiceAccountDetail {
    return {
      ...this.toView(record),
      credentials: record.credentials.map((credential) => ({
        clientId: credential.clientId,
        createdAt: credential.createdAt.toISOString(),
        expiresAt: credential.expiresAt?.toISOString() ?? null,
        id: credential.id,
        lastUsedAt: credential.lastUsedAt?.toISOString() ?? null,
        revokedAt: credential.revokedAt?.toISOString() ?? null,
        status: credential.status,
      })),
    };
  }

  private auditState(record: ServiceAccountRecord) {
    return {
      description: record.description,
      name: record.name,
      scopes: fromDatabaseScopes(record.scopes),
      status: record.status,
      version: record.version,
    };
  }

  private versionConflict(): ConflictException {
    return new ConflictException('A Service Account foi alterada por outra sessão.');
  }
}
